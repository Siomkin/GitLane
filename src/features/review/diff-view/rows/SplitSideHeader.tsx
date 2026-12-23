import { DIFF_ADD, DIFF_DEL } from "@/lib/diffTones";
import { MONO_FONT } from "@/lib/ui";
import { countsLabel } from "@/features/review/diff-view/model/diffRows";
import type { SplitSide } from "@/features/review/diff-view/model/reviewSideLabels";

/** The heading row of a split diff: which version each column shows, and how
 * many lines it lost or gained. */
export function SplitSideHeader({
  sides,
  add,
  del,
  gutterWidth,
}: {
  sides: [SplitSide, SplitSide];
  add: number;
  del: number;
  /** Width of the controls column between the halves, when there is one. */
  gutterWidth?: number;
}) {
  const half = (side: SplitSide, sign: "−" | "+", color: string, count: string) => (
    <div className="flex min-w-0 flex-1 items-center gap-2 px-3">
      <span
        aria-hidden
        className="grid h-4 w-4 flex-none place-items-center rounded text-[11px] font-bold leading-none text-white"
        style={{ background: color }}
      >
        {sign}
      </span>
      <span className="min-w-0 truncate font-medium text-neutral-700 dark:text-neutral-200">{side.title}</span>
      {side.subtitle && (
        <span className="min-w-0 truncate text-[11px]" style={{ fontFamily: MONO_FONT }}>
          {side.subtitle}
        </span>
      )}
      <span className="ml-auto flex-none text-[11px] tabular-nums" style={{ fontFamily: MONO_FONT }}>
        {count}
      </span>
    </div>
  );
  return (
    <div
      data-testid="split-sides"
      className="flex h-7 flex-none items-center border-b border-black/5 text-[11.5px] text-neutral-500 dark:border-white/5 dark:text-neutral-400"
    >
      {half(sides[0], "−", DIFF_DEL, countsLabel(0, del))}
      {gutterWidth != null && <span className="flex-none" style={{ width: gutterWidth }} />}
      {half(sides[1], "+", DIFF_ADD, countsLabel(add, 0))}
    </div>
  );
}
