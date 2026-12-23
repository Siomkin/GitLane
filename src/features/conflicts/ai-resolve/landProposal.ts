// Where an agent's answer goes once it arrives: into the Result pane, as the
// user's own editable resolution — never straight to disk.
//
// An answer that aligns onto the file's hunks becomes per-hunk state (a
// side where the agent picked one wholesale, custom text where it rewrote), so
// the user can still undo a single hunk. One that doesn't align becomes a
// whole-file rewrite, which the Result pane shows as one editor.

import type { ConflictResolver } from "@/features/conflicts/useConflictResolver";
import { alignProposal } from "./proposalPicks";

/** Land one agent answer in the resolver, in a view that lets the user edit it. */
export function landProposal(
  resolver: Pick<
    ConflictResolver,
    "setFileResolution" | "decide" | "setCustomResolution" | "applyPending" | "mode" | "setMode"
  >,
  path: string,
  proposal: string,
  /** The conflicted body the answer was produced from (GL-180 staleness). */
  source: string,
): void {
  const hunks = alignProposal(source, proposal);
  if (!hunks) {
    resolver.setFileResolution(path, proposal, source);
  } else {
    for (const hunk of hunks) {
      if (hunk.verdict === "rewrote" || hunk.verdict === "dropped") {
        resolver.setCustomResolution(path, hunk.idx, hunk.ai);
      } else {
        resolver.decide(path, hunk.idx, hunk.verdict);
      }
    }
    // The agent worked from git's merged text, which already has these.
    resolver.applyPending(path);
  }
  // Inline has no Result to review the answer in.
  if (resolver.mode === "inline") resolver.setMode("three-way");
}
