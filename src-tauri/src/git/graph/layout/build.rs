//! The graph walk: revwalk seeding, stash interleaving, lane assignment, and
//! edge resolution.

use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

use git2::{Oid, Repository, Sort};

use crate::git::types::{CommitNode, GraphEdge, RefLabel, RepoGraph, StashRef};

use super::super::refs::scan_refs_and_seed;
pub(crate) use super::super::refs::seed_walk;
use super::super::stashes::{StashMeta, read_in_window_stashes};
use super::lanes::{Lane, LaneKind, alloc_lane};

fn oid_to_hex(oid: Oid) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let bytes = oid.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[usize::from(b >> 4)]);
        out.push(HEX[usize::from(b & 0x0f)]);
    }
    String::from_utf8(out).unwrap_or_else(|_| oid.to_string())
}

/// Build the laid-out graph for `repo`, walking at most `limit` commits.
pub fn build(repo: &Repository, limit: usize) -> Result<RepoGraph, git2::Error> {
    build_profiled(repo, limit).map(|(graph, _metrics)| graph)
}

#[derive(Clone, Copy, Debug, Default)]
#[cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "only the graph performance tests read the timings"
    )
)]
pub struct GraphBuildMetrics {
    pub refs: Duration,
    pub revwalk: Duration,
    pub layout: Duration,
    pub edges: Duration,
    pub total: Duration,
}

/// Assign a lane for `oid` and update `lanes` for its `parents`.
///
/// `lanes[i]` holds the parent oid that lane `i` is reserved for (or None),
/// plus which *kind* of reservation it is: a plain first-parent continuation,
/// a *branch root* (opened because a merge pulled the parent in as a topic
/// branch — what lets stacked branches keep their own columns instead of
/// collapsing onto one lane), or *blocked* (holding the column open for
/// HEAD's in-flight hand-off connector; renders nothing, claims nothing —
/// see the hand-off comment below).
fn assign_lane(
    lanes: &mut Vec<Option<Lane>>,
    lane_count: &mut usize,
    oid: Oid,
    parents: &[Oid],
    is_head: bool,
) -> usize {
    // Claim a lane for this commit. Several lanes may await it: a branch-root
    // reservation (a merge introduced it as a topic branch) wins so the
    // branch renders in its own column; otherwise the lowest first-parent
    // continuation wins. Every other lane awaiting this oid is freed — those
    // become connector edges resolved later from (row, lane).
    let mut root_lane: Option<usize> = None;
    let mut cont_lane: Option<usize> = None;
    for (slot, lane_state) in lanes.iter().enumerate() {
        // A blocked lane is only holding the column open for an in-flight
        // connector — it never renders the commit it points at.
        if let Some(l) = lane_state
            && l.waiting == oid
            && l.kind != LaneKind::Blocked
        {
            if l.kind == LaneKind::Root {
                root_lane.get_or_insert(slot);
            } else {
                cont_lane.get_or_insert(slot);
            }
        }
    }
    // The checked-out commit is no exception: when a merge awaits it as a
    // topic branch while a branch stacked on top of it also awaits it as a
    // first parent, taking the continuation would render HEAD inside the
    // stacked branch's column and drag the merge's connector down through
    // that branch's commits — reading as if the merge had absorbed it.
    let lane = root_lane.or(cont_lane).unwrap_or_else(|| alloc_lane(lanes));
    for (slot, lane_state) in lanes.iter_mut().enumerate() {
        if slot != lane && matches!(lane_state.as_ref(), Some(l) if l.waiting == oid) {
            *lane_state = None;
        }
    }

    // Reserve onward lanes for parents: the first parent continues this lane;
    // each additional (merge) parent opens its own branch-root lane *iff* its
    // commit isn't already spoken for. If some lane already awaits that parent,
    // the branch it belongs to has finished rendering above and handed the
    // lane off — so collapse into it instead of opening a redundant column.
    // This is what keeps a branch merged more than once (and the shallow
    // hand-off between sequential branches) in a single lane, while genuinely
    // concurrent stacked branches — whose merges are reached before their
    // commits render — still fan out into their own columns.
    if parents.is_empty() {
        lanes[lane] = None;
    } else {
        let handoff_head = is_head && lanes.iter().enumerate().any(|(slot, s)| {
            slot != lane
                && matches!(s, Some(l) if l.waiting == parents[0] && l.kind != LaneKind::Blocked)
        });
        lanes[lane] = Some(if handoff_head {
            // The checked-out branch hands its first parent off to the lane
            // that already awaits it, so the trunk stays visually continuous
            // below HEAD. But HEAD's own column must stay *blocked* until the
            // parent renders: its connector is drawn straight down this lane,
            // so releasing the slot here would let the next branch root
            // allocate it and have that connector run through the unrelated
            // branch's commits — reading as if HEAD descended from it.
            Lane::blocked(parents[0])
        } else {
            Lane::cont(parents[0])
        });
        for &p in &parents[1..] {
            // Already awaited → collapse onto that lane instead of opening a
            // redundant column — and *promote* the reservation to branch-root
            // priority. This merge's connector is drawn vertically down the
            // destination lane, so `p` must keep rendering there: a lower slot
            // freed later (e.g. a released blocked column) can pick up its own
            // continuation reservation for the same commit, and without the
            // promotion that lower lane would win the claim and drag the
            // connector through whatever renders in between.
            if let Some(l) = lanes
                .iter_mut()
                .flatten()
                .find(|l| l.waiting == p && l.kind != LaneKind::Blocked)
            {
                l.kind = LaneKind::Root;
                continue;
            }
            let l = alloc_lane(lanes);
            lanes[l] = Some(Lane::root(p));
        }
    }

    *lane_count = (*lane_count).max(lanes.len());
    lane
}

/// Lay out one in-window stash. A stash node carries just its base as a single
/// (synthetic) parent, so it reserves one lane held open to the base — never
/// fanning out to the stash's index/untracked parents, which aren't real history.
fn push_stash_node(
    stash: &StashMeta,
    lanes: &mut Vec<Option<Lane>>,
    lane_count: &mut usize,
    nodes: &mut Vec<CommitNode>,
    pos_of: &mut HashMap<Oid, (usize, usize)>,
    pending_edges: &mut Vec<(usize, usize, usize, Oid)>,
) {
    let row = nodes.len();
    let parents = [stash.base];
    let lane = assign_lane(lanes, lane_count, stash.oid, &parents, false);
    pos_of.insert(stash.oid, (row, lane));
    pending_edges.push((row, lane, 0, stash.base));
    let id = oid_to_hex(stash.oid);
    let short_id = id[..id.len().min(7)].to_string();
    nodes.push(CommitNode {
        id,
        short_id,
        summary: stash.message.clone(),
        body: String::new(),
        author_name: String::new(),
        author_email: String::new(),
        timestamp: stash.timestamp,
        parents: vec![oid_to_hex(stash.base)],
        lane,
        row,
        refs: Vec::new(),
        stash: Some(StashRef {
            index: stash.index,
            message: stash.message.clone(),
        }),
    });
}

/// Build the graph while returning coarse phase timings. Only the ignored
/// `benchmark_fixture` test (`bun run bench:graph`) reads them; the re-exports
/// are `#[cfg(test)]` and production goes through [`build`], which drops them.
pub fn build_profiled(
    repo: &Repository,
    limit: usize,
) -> Result<(RepoGraph, GraphBuildMetrics), git2::Error> {
    let total_started = Instant::now();
    // Walk in date order (libgit2's `TOPOLOGICAL | TIME`): children before
    // parents, with commit time as the tie-breaker. In the common case this
    // keeps a run of trunk merges grouped near the top and lets each merged
    // topic branch cascade *below* them — the grouped swimlane shape.
    // It's a heuristic, not a guarantee: the grouping rides on commit
    // timestamps, so rebased or clock-skewed branches whose commits predate
    // their own merge can interleave differently. Tips still surface first, so
    // the newest commits land at the top.
    //
    // This pairs with the branch-root lane assignment in [`assign_lane`]: each
    // merge's second parent gets its own column held open until the branch
    // renders, so the long merge connectors run down empty lanes instead of
    // overlapping commits. (Pure `Sort::TOPOLOGICAL` would tend to interleave
    // each merge directly above its own branch — a tidy staircase, but not the
    // grouped look here.)
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;

    let refs_scan_started = Instant::now();
    let scanned_refs = scan_refs_and_seed(repo, &mut walk);
    let refs_scan_elapsed = refs_scan_started.elapsed();

    let revwalk_started = Instant::now();
    // Collect one extra to detect truncation.
    let mut oids: Vec<Oid> = Vec::with_capacity(limit.min(8_192).saturating_add(1));
    for oid in walk {
        let oid = oid?;
        oids.push(oid);
        if oids.len() > limit {
            break;
        }
    }
    let truncated = oids.len() > limit;
    if truncated {
        oids.truncate(limit);
    }
    let revwalk_elapsed = revwalk_started.elapsed();

    let refs_map_started = Instant::now();
    let mut visible_oids: HashSet<Oid> = HashSet::with_capacity(oids.len());
    visible_oids.extend(oids.iter().copied());
    let head_oid_raw = scanned_refs.head_oid();
    let mut refs_map: HashMap<Oid, Vec<RefLabel>> =
        scanned_refs.into_ref_map(&visible_oids, oid_to_hex);
    let head = head_oid_raw.map(oid_to_hex);
    let head_target = head_oid_raw.filter(|oid| visible_oids.contains(oid));
    let refs_elapsed = refs_scan_elapsed + refs_map_started.elapsed();

    let layout_started = Instant::now();
    let stash_metas = read_in_window_stashes(repo, &visible_oids);
    let total_nodes = oids.len() + stash_metas.len();
    let mut lanes: Vec<Option<Lane>> = head_target
        .map(|oid| vec![Some(Lane::cont(oid))])
        .unwrap_or_default();
    let mut nodes: Vec<CommitNode> = Vec::with_capacity(total_nodes);
    let mut pos_of: HashMap<Oid, (usize, usize)> = HashMap::with_capacity(total_nodes);
    let mut pending_edges: Vec<(usize, usize, usize, Oid)> = Vec::with_capacity(total_nodes);
    let mut parents_buf: Vec<Oid> = Vec::with_capacity(4);
    let mut lane_count = 0usize;
    let mut wip_lane: Option<usize> = None;
    let mut next_stash = 0usize;

    for &oid in &oids {
        let commit = repo.find_commit(oid)?;
        let ct = commit.time().seconds();
        // Inject stashes whose base is in the window, merged into the date-ordered
        // walk: emit each stash created at-or-after this commit's time just before
        // it, so it slots in where it was created — then `assign_lane` holds its
        // lane open down to the base (fan shifts right).
        // Tie-break: `>=` (not `>`). A stash's committer time is always >= its
        // base's, so on a tie the stash must still emit *above* the base — a
        // synthetic child has to render before its parent or the reserved
        // lane/edge would invert.
        while next_stash < stash_metas.len() && stash_metas[next_stash].timestamp >= ct {
            push_stash_node(
                &stash_metas[next_stash],
                &mut lanes,
                &mut lane_count,
                &mut nodes,
                &mut pos_of,
                &mut pending_edges,
            );
            next_stash += 1;
        }

        let row = nodes.len();
        parents_buf.clear();
        parents_buf.extend(commit.parent_ids());
        let is_head = head_target == Some(oid);
        let lane = assign_lane(&mut lanes, &mut lane_count, oid, &parents_buf, is_head);
        if is_head {
            wip_lane = Some(lane);
        }
        pos_of.insert(oid, (row, lane));
        for (parent_index, &poid) in parents_buf.iter().enumerate() {
            pending_edges.push((row, lane, parent_index, poid));
        }

        let author = commit.author();
        let id = oid_to_hex(oid);
        let short_id = id[..id.len().min(7)].to_string();
        nodes.push(CommitNode {
            id,
            short_id,
            // Lossy-decode so a non-UTF-8 commit message degrades to a
            // readable approximation instead of an empty summary/body.
            summary: commit
                .summary_bytes()
                .map(|b| String::from_utf8_lossy(b).into_owned())
                .unwrap_or_default(),
            body: commit
                .body_bytes()
                .map(|b| String::from_utf8_lossy(b).trim().to_string())
                .unwrap_or_default(),
            author_name: author.name().ok().unwrap_or("").to_string(),
            author_email: author.email().ok().unwrap_or("").to_string(),
            timestamp: ct,
            parents: parents_buf.iter().copied().map(oid_to_hex).collect(),
            lane,
            row,
            refs: refs_map.remove(&oid).unwrap_or_default(),
            stash: None,
        });
    }

    while next_stash < stash_metas.len() {
        push_stash_node(
            &stash_metas[next_stash],
            &mut lanes,
            &mut lane_count,
            &mut nodes,
            &mut pos_of,
            &mut pending_edges,
        );
        next_stash += 1;
    }
    let layout_elapsed = layout_started.elapsed();

    // Resolve edges now that every visible commit has a (row, lane).
    let edges_started = Instant::now();
    let mut edges: Vec<GraphEdge> = Vec::with_capacity(pending_edges.len());
    for (from_row, from_lane, parent_index, poid) in pending_edges {
        let Some(&(to_row, to_lane)) = pos_of.get(&poid) else {
            continue; // parent beyond the truncation window
        };
        edges.push(GraphEdge {
            from_row,
            from_lane,
            to_row,
            to_lane,
            parent_index,
            color: to_lane,
        });
    }
    let edges_elapsed = edges_started.elapsed();

    Ok((
        RepoGraph {
            commits: nodes,
            edges,
            lane_count,
            wip_lane,
            head,
            truncated,
        },
        GraphBuildMetrics {
            refs: refs_elapsed,
            revwalk: revwalk_elapsed,
            layout: layout_elapsed,
            edges: edges_elapsed,
            total: total_started.elapsed(),
        },
    ))
}
