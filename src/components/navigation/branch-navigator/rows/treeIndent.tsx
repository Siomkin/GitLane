/** Shared indentation geometry and vertical guide hairlines for tree rows
 * (`TreeGroupRow` and `BranchRow`) so nested folders, leaves, and shifted pin
 * controls stay in lockstep. */

/** Indent per tree depth level, in px. */
export const TREE_INDENT_PX = 16;

/** Cap visual indentation so deeply nested slash paths never crush the label. */
export const MAX_TREE_INDENT_DEPTH = 6;

/** Left offset of the depth-0 guide hairline, aligned with the disclosure chevron. */
const GUIDE_BASE_LEFT_PX = 14;

export function treeVisualDepth(depth: number): number {
  return Math.min(Math.max(0, depth), MAX_TREE_INDENT_DEPTH);
}

export function treeIndentPx(depth: number): number {
  return treeVisualDepth(depth) * TREE_INDENT_PX;
}

/** Subtle vertical 1px guide hairlines for ancestor columns `0..visualDepth - 1`. */
export function IndentGuides({ depth }: { depth: number }) {
  const count = treeVisualDepth(depth);
  if (count === 0) return null;
  return (
    <>
      {Array.from({ length: count }, (_, col) => (
        <span
          key={col}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-px bg-black/5 dark:bg-white/5"
          style={{ left: GUIDE_BASE_LEFT_PX + col * TREE_INDENT_PX }}
        />
      ))}
    </>
  );
}
