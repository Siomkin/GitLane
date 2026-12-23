// The strip between a side and Result: a ribbon joining the block's lines on
// both sides of it, and the buttons that move them across.

import { useTranslation } from "react-i18next";
import { CheckIcon, CloseIcon, UndoIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import type { LayoutItem, ThreeWayLayout } from "./layout";
import type { ResultActions } from "./ResultPane";
import { LINE_H, involves, type Side } from "./styles";

const WIDTH = 34;

function ribbonColor(item: LayoutItem, side: Side): string {
  if (item.block.kind === "conflict") return item.decided ? "text-sky-500/20" : "text-amber-400/25";
  return side === "ours" ? "text-[color:var(--accent)]/20" : "text-[color:var(--theirs)]/20";
}

const Ribbon = ({ item, side }: { item: LayoutItem; side: Side }) => {
  const own = item.block[side].length * LINE_H;
  const result = (item.placeholder ? item.height : item.header + item.result.length) * LINE_H;
  const [left, right] = side === "ours" ? [own, result] : [result, own];
  const mid = WIDTH / 2;
  return (
    <svg
      aria-hidden
      width={WIDTH}
      height={item.height * LINE_H}
      className={cn("pointer-events-none absolute inset-0", ribbonColor(item, side))}
    >
      <path d={`M0 0H${WIDTH}V${right}C${mid} ${right} ${mid} ${left} 0 ${left}Z`} fill="currentColor" />
    </svg>
  );
};

const BUTTON = cn("grid h-4 shrink-0 place-items-center rounded border text-[11px] font-bold leading-none", focusRing);

const GutterButtons = ({ item, side, actions }: { item: LayoutItem; side: Side; actions: ResultActions }) => {
  const { t } = useTranslation("conflicts");
  const conflict = item.block.kind === "conflict";
  if (item.decided) {
    const label = t("threeWay.undo");
    const Icon = item.edit?.kind === "custom" ? UndoIcon : item.edit?.kind === "ignore" ? CloseIcon : CheckIcon;
    return (
      <button
        type="button"
        title={label}
        aria-label={label}
        onClick={() => actions.onUndo(item)}
        className={cn(BUTTON, "w-[22px] border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300")}
      >
        <Icon className="h-3 w-3" />
      </button>
    );
  }
  const other: Side = side === "ours" ? "theirs" : "ours";
  const accept = t(`threeWay.${conflict ? "accept" : "applyChange"}.${side}`);
  const ignore = t(`threeWay.${conflict ? "ignoreConflict" : "ignoreChange"}.${side}`);
  return (
    <>
      <button
        type="button"
        title={accept}
        aria-label={accept}
        onClick={() => (conflict ? actions.onDecide(item.block.regionIdx, side) : actions.onApply(item))}
        className={cn(
          BUTTON,
          "w-[14px]",
          side === "ours"
            ? "border-transparent bg-[var(--accent)] text-white hover:brightness-110"
            : "border-transparent bg-[var(--theirs)] text-[color:var(--bg)] hover:brightness-110",
        )}
      >
        {side === "ours" ? "»" : "«"}
      </button>
      <button
        type="button"
        title={ignore}
        aria-label={ignore}
        onClick={() => (conflict ? actions.onDecide(item.block.regionIdx, other) : actions.onIgnore(item))}
        className={cn(
          BUTTON,
          "w-[14px] border-black/10 bg-white text-neutral-500 hover:bg-neutral-100 dark:border-white/15 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700",
        )}
      >
        <CloseIcon className="h-2.5 w-2.5" />
      </button>
    </>
  );
};

export const Gutter = ({
  side,
  layout,
  visible,
  actions,
}: {
  side: Side;
  layout: ThreeWayLayout;
  visible: LayoutItem[];
  actions: ResultActions;
}) => (
  <div className="relative bg-black/[0.02] dark:bg-white/[0.02]" style={{ height: layout.rows * LINE_H }}>
    {visible.map((item) => {
      // A typed-over context line belongs to neither side; its undo sits left.
      const typed = side === "ours" && item.block.kind === "context" && item.decided && !item.rewrite;
      if (!typed && !involves(item, side)) return null;
      return (
        <div
          key={item.idx}
          className="absolute inset-x-0"
          style={{ top: item.top * LINE_H, height: item.height * LINE_H }}
        >
          {!typed && <Ribbon item={item} side={side} />}
          {/* Sticky, so a block taller than the view keeps its buttons in reach. */}
          <div className="sticky top-8 flex h-5 items-center justify-center gap-0.5">
            <GutterButtons item={item} side={side} actions={actions} />
          </div>
        </div>
      );
    })}
  </div>
);
