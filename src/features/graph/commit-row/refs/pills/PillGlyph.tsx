import {
  CheckIcon,
  CloudIcon,
  GitBranchIcon,
  TagIcon,
  TreeIcon,
} from "@/components/ui/icons";
import type { RefPillIcon } from "./refPillModel";

/** The ref-pill glyphs, keyed by the model's icon discriminant. Shared by
 * RefPill and CombinedRefPill — uses the shared icon set from `ui/icons.tsx`.
 * Color comes from the pill's text color except the neutral worktree/fork
 * glyphs (accent is reserved for the active state). */
export function PillGlyph({ icon }: { icon: RefPillIcon }) {
  switch (icon) {
    case "current":
      return <CheckIcon strokeWidth={2.5} className="h-3 w-3 shrink-0" />;
    case "tag":
      return <TagIcon strokeWidth={1.7} className="h-3 w-3 shrink-0" />;
    case "remote":
      return <CloudIcon strokeWidth={1.7} className="h-3 w-3 shrink-0" />;
    case "worktree":
      // Checked out in another worktree → the worktree glyph instead of the
      // plain branch fork. Neutral (not accent): accent is reserved for the
      // *active* worktree, and this branch lives in a non-active one.
      return <TreeIcon className="h-3 w-3 shrink-0 text-neutral-400" />;
    case "branch":
      return <GitBranchIcon strokeWidth={1.7} className="h-3 w-3 shrink-0 text-neutral-400" />;
  }
}
