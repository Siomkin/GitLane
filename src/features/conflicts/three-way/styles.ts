// Metrics and tints the three columns and the gutters between them share.

import { cn } from "@/lib/cn";
import type { CSSProperties } from "react";
import { MONO_FONT } from "@/lib/ui";
import type { LayoutItem } from "./layout";

export const LINE_H = 20;
/** Line-number gutter; wide enough for six digits. */
export const NUM_W = 48;
export const COLUMNS = "grid grid-cols-[minmax(0,1fr)_34px_minmax(0,1.08fr)_34px_minmax(0,1fr)]";
export const CODE_BOX: CSSProperties = {
  fontFamily: MONO_FONT,
  fontSize: "12px",
  lineHeight: `${LINE_H}px`,
  tabSize: 4,
};
export const NUM = "shrink-0 select-none pr-2 text-right text-neutral-300 dark:text-neutral-600";
/** Rows a shorter column is padded with. */
export const PADDING_FILL =
  "bg-[repeating-linear-gradient(135deg,transparent_0_5px,rgb(127_127_127/0.09)_5px_6px)]";

export type Side = "ours" | "theirs";

export const MARK: Record<Side, string> = {
  ours: "color-mix(in srgb, var(--accent) 38%, transparent)",
  theirs: "color-mix(in srgb, var(--theirs) 38%, transparent)",
};

/** Whether this side's version of the block is one the user decides about. */
export const involves = (item: LayoutItem, side: Side) =>
  !item.rewrite && (item.block.kind === "conflict" || item.block.kind === (side === "ours" ? "left" : "right"));

/** Background of a side's lines. The outer edge names the state: amber for an
 * open conflict, the side's own color for a one-side change. */
export function sideTint(item: LayoutItem, side: Side): string {
  if (!involves(item, side)) return "";
  const open = item.block.kind === "conflict" && !item.decided;
  return cn(
    side === "ours" ? "border-l-2 bg-[var(--accent-soft)]" : "border-r-2 bg-[var(--theirs-soft)]",
    open ? "border-amber-400" : side === "ours" ? "border-[color:var(--accent)]" : "border-[color:var(--theirs)]",
    item.decided && "opacity-60",
  );
}

/** Background of the block in the Result column. */
export function resultTint({ block, decided, rewrite, edit }: LayoutItem): string {
  if (rewrite) return "bg-sky-500/10";
  if (block.kind === "conflict") {
    return decided
      ? "border-l-2 border-sky-400 bg-sky-500/10"
      : "border-y border-dashed border-amber-400/70 bg-amber-400/10";
  }
  if (edit?.kind === "custom") return "border-l-2 border-sky-400 bg-sky-500/[0.06]";
  if (block.kind === "context" || edit?.kind === "ignore") return "";
  const left = block.kind === "left";
  if (!decided) {
    return cn("border-y border-dashed", left ? "border-[color:var(--accent)]/50" : "border-[color:var(--theirs)]/50");
  }
  return left ? "bg-[var(--accent-soft)]" : "bg-[var(--theirs-soft)]";
}
