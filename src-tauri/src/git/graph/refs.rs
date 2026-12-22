//! Ref and HEAD labels for visible graph commits, plus single-pass revwalk seeding.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use git2::{ObjectType, Oid, Repository};

use crate::git::read::{open_path, parse_oid};
use crate::git::types::RefLabel;

#[derive(Clone, Copy)]
enum RefKindTag {
    Branch,
    Remote,
    Tag,
}

impl RefKindTag {
    fn as_str(self) -> &'static str {
        match self {
            RefKindTag::Branch => "branch",
            RefKindTag::Remote => "remote",
            RefKindTag::Tag => "tag",
        }
    }
}

struct RawRef {
    oid: Oid,
    name: String,
    kind: RefKindTag,
    target_oid: Option<Oid>,
}

/// Refs and HEAD collected during the single `repo.references()` pass that seeds
/// the revwalk, ready to filter against `visible_oids` once the walk finishes.
pub(super) struct ScannedRefs {
    refs: Vec<RawRef>,
    head_oid: Option<Oid>,
    head_label: Option<String>,
}

impl ScannedRefs {
    pub(super) fn head_oid(&self) -> Option<Oid> {
        self.head_oid
    }

    pub(super) fn into_ref_map(
        self,
        visible_oids: &BTreeSet<Oid>,
        hex: fn(Oid) -> String,
    ) -> BTreeMap<Oid, Vec<RefLabel>> {
        let mut map: BTreeMap<Oid, Vec<RefLabel>> = BTreeMap::new();
        for entry in self.refs {
            if !visible_oids.contains(&entry.oid) {
                continue;
            }
            map.entry(entry.oid).or_default().push(RefLabel {
                name: entry.name,
                kind: entry.kind.as_str().to_string(),
                target_oid: entry.target_oid.map(hex),
            });
        }

        // Mark HEAD so the renderer can highlight the checked-out tip.
        if let Some(oid) = self.head_oid
            && visible_oids.contains(&oid)
        {
            map.entry(oid).or_default().push(RefLabel {
                name: self.head_label.unwrap_or_else(|| "HEAD".to_string()),
                kind: "head".to_string(),
                target_oid: None,
            });
        }

        map
    }
}

/// Seed `walk` with exactly the tips the commit graph walks: every branch,
/// remote-tracking ref and tag, HEAD, and each linked worktree's detached
/// HEAD. History search seeds through this too, so every search hit can be
/// revealed by paging the graph.
pub(crate) fn seed_walk(repo: &Repository, walk: &mut git2::Revwalk<'_>) {
    let _ = seed_from_refs(repo, walk, false);
}

/// Single-pass seeding + ref metadata collection for [`super::layout::build_profiled`].
pub(super) fn scan_refs_and_seed(repo: &Repository, walk: &mut git2::Revwalk<'_>) -> ScannedRefs {
    seed_from_refs(repo, walk, true)
}

/// The commit a checkout's private `gitdir` is detached on, if it is. Reftable
/// repositories keep HEAD in their ref tables and leave a fixed placeholder in
/// the file, so only they pay for a repository open.
fn detached_head(repo: &Repository, gitdir: &Path) -> Option<Oid> {
    let contents = std::fs::read_to_string(gitdir.join("HEAD")).ok()?;
    if contents.trim() != "ref: refs/heads/.invalid" {
        return parse_oid(repo, contents.trim()).ok();
    }
    let checkout = open_path(gitdir).ok()?;
    if !checkout.head_detached().ok()? {
        return None;
    }
    checkout.head().ok()?.target()
}

/// Seed from every branch and remote-tracking tip so branches outside HEAD's
/// history still show. Tags are also seeds: release tags can point at commits
/// that were never merged back to a branch. They still compete inside the same
/// `limit` window as branch tips, but tag-only commits should be eligible to
/// appear. Every seed failure is tolerated; an empty walk simply yields an
/// empty graph rather than aborting the read.
fn seed_from_refs(repo: &Repository, walk: &mut git2::Revwalk<'_>, collect: bool) -> ScannedRefs {
    let mut seeded: BTreeSet<Oid> = BTreeSet::new();
    let mut collected: Vec<RawRef> = Vec::new();
    let odb = repo.odb().ok();

    if let Ok(refs) = repo.references() {
        for r in refs.flatten() {
            let kind = if r.is_branch() {
                RefKindTag::Branch
            } else if r.is_remote() {
                RefKindTag::Remote
            } else if r.is_tag() {
                RefKindTag::Tag
            } else {
                continue;
            };

            let shorthand = r.shorthand().ok().unwrap_or("");
            let keep_label = collect && !shorthand.is_empty() && !shorthand.ends_with("/HEAD");

            match kind {
                RefKindTag::Branch | RefKindTag::Remote => {
                    let direct_target = r.target();
                    let seed_oid =
                        direct_target.or_else(|| r.resolve().ok().and_then(|res| res.target()));
                    if let Some(oid) = seed_oid
                        && seeded.insert(oid)
                    {
                        let _ = walk.push(oid);
                    }
                    if keep_label && let Some(oid) = direct_target {
                        collected.push(RawRef {
                            oid,
                            name: shorthand.to_string(),
                            kind,
                            target_oid: None,
                        });
                    }
                }
                RefKindTag::Tag => {
                    // Lightweight tags have a direct commit target; annotated tags
                    // need one peel through the tag object. Use ODB header lookup
                    // first so lightweight tags never decompress commit objects.
                    // Keep the unpeeled target too: deletion must CAS the exact
                    // tag object the user saw.
                    let target = r.target();
                    let commit_oid = if let Some(t) = target {
                        match odb.as_ref().and_then(|o| o.read_header(t).ok()) {
                            Some((_, ObjectType::Commit)) => Some(t),
                            Some((_, ObjectType::Tag)) | None => {
                                r.peel_to_commit().ok().map(|c| c.id())
                            }
                            Some(_) => None,
                        }
                    } else {
                        r.peel_to_commit().ok().map(|c| c.id())
                    };
                    if let Some(oid) = commit_oid {
                        if seeded.insert(oid) {
                            let _ = walk.push(oid);
                        }
                        if keep_label {
                            collected.push(RawRef {
                                oid,
                                name: shorthand.to_string(),
                                kind: RefKindTag::Tag,
                                target_oid: target,
                            });
                        }
                    }
                }
            }
        }
    }

    // Resolve HEAD once for both seeding and the "head" label.
    let head_ref = repo.head().ok();
    let head_oid = head_ref
        .as_ref()
        .and_then(|h| h.peel_to_commit().ok())
        .map(|c| c.id());
    let head_label = if collect {
        head_ref.as_ref().map(|h| {
            h.shorthand()
                .ok()
                .map(str::to_string)
                .unwrap_or_else(|| "HEAD".to_string())
        })
    } else {
        None
    };
    if let Some(oid) = head_oid
        && seeded.insert(oid)
    {
        let _ = walk.push(oid);
    }

    // Linked worktrees' HEADs are seeds too: a *detached* worktree can park on
    // a commit no ref reaches any more (e.g. its branch was rebased away).
    // Without this seed that commit never enters the graph, so its worktree
    // pill can't render and navigating to it from the branch popup pages to the
    // end of history and gives up. A worktree HEAD on a branch resolves through
    // the refs/heads pass above; only the raw-oid (detached) form needs an
    // explicit push. Failures (stale worktree metadata, pruned commits) are
    // tolerated like the other seeds.
    if let Ok(names) = repo.worktrees() {
        for name in names.iter() {
            let Ok(name) = name else { continue };
            let gitdir = repo.commondir().join("worktrees").join(name);
            if let Some(oid) = detached_head(repo, &gitdir)
                && seeded.insert(oid)
            {
                let _ = walk.push(oid);
            }
        }
    }
    // Seen from a linked worktree, `repo.head()` is that worktree's HEAD and the
    // loop above lists only the linked ones, so the main checkout's HEAD
    // (`<commondir>/HEAD`) needs the same detached-form seed.
    if repo.is_worktree()
        && let Some(oid) = detached_head(repo, repo.commondir())
        && seeded.insert(oid)
    {
        let _ = walk.push(oid);
    }

    ScannedRefs {
        refs: collected,
        head_oid,
        head_label,
    }
}
