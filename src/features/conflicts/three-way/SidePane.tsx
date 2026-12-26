// One side's column (Yours or Theirs): its own lines, read-only, with syntax
// colors and changed-word marks. Only rows near the viewport are mounted.

import { useCallback, useMemo, useRef } from "react";
import { CodeTokens } from "@/components/ui/CodeTokens";
import { useVirtualCopy } from "@/hooks/useVirtualCopy";
import { cn } from "@/lib/cn";
import type { Language } from "@/lib/highlight";
import type { LayoutItem, ThreeWayLayout } from "./layout";
import { stripCr } from "./lineDiff";
import { marksFor } from "./wordMarks";
import { CODE_BOX, CONFLICT_MARK, LINE_H, MARK, NUM, NUM_W, PADDING_FILL, involves, sideTint, type Side } from "./styles";

const SideLine = ({ item, side, index, lang }: { item: LayoutItem; side: Side; index: number; lang: Language }) => {
  const marked = involves(item, side) && !item.decided;
  const marks = useMemo(
    () => (marked ? marksFor(item.block, side, index) : undefined),
    [marked, item.block, side, index],
  );
  return (
    <>
      <span className={NUM} style={{ width: NUM_W }}>
        {item.startNo[side] + index}
      </span>
      <CodeTokens content={stripCr(item.block[side][index] ?? "")} lang={lang} marks={marks} markColor={item.block.kind === "conflict" ? CONFLICT_MARK : MARK[side]} />
    </>
  );
};

const rowOf = ({ item, index }: { item: LayoutItem; index: number }) => item.top + item.header + index;

export const SidePane = ({
  side,
  layout,
  visible,
  first,
  last,
  lang,
}: {
  side: Side;
  layout: ThreeWayLayout;
  /** Blocks that reach into the mounted row range `[first, last]`. */
  visible: LayoutItem[];
  first: number;
  last: number;
  lang: Language;
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => layout.items.flatMap((item) => item.block[side]), [layout, side]);
  const ends = useVirtualCopy(listRef, lines.length, useCallback((i: number) => stripCr(lines[i] ?? ""), [lines]));

  const rows = visible.flatMap((item) => {
    const start = item.top + item.header;
    const from = Math.max(0, first - start);
    const to = Math.min(item.block[side].length, last - start + 1);
    return Array.from({ length: Math.max(0, to - from) }, (_, i) => ({ item, index: from + i }));
  });
  // Where the user's selection starts and ends stays mounted while scrolled away.
  for (const end of ends) {
    if (rows.some((row) => row.item.startNo[side] - 1 + row.index === end)) continue;
    const item = layout.items.find(
      (it) => it.startNo[side] - 1 <= end && end < it.startNo[side] - 1 + it.block[side].length,
    );
    if (item) rows.push({ item, index: end - (item.startNo[side] - 1) });
  }
  rows.sort((a, b) => rowOf(a) - rowOf(b));

  return (
    <div className="overflow-x-auto overflow-y-hidden" data-side={side}>
      <div className="relative w-max min-w-full" style={{ ...CODE_BOX, height: layout.rows * LINE_H }}>
        <div aria-hidden className="invisible h-0 whitespace-pre pr-4" style={{ paddingLeft: NUM_W }}>
          {stripCr(layout.widest[side])}
        </div>
        {visible.map((item) => {
          const own = item.block[side].length;
          return (
            <div key={item.idx} aria-hidden className="absolute inset-x-0" style={{ top: (item.top + item.header) * LINE_H }}>
              <div className={cn("box-border", sideTint(item, side))} style={{ height: own * LINE_H }} />
              {(item.block.kind === "left" || item.block.kind === "right") && (
                <div className={PADDING_FILL} style={{ height: (item.height - item.header - own) * LINE_H }} />
              )}
            </div>
          );
        })}
        <div ref={listRef}>
          {rows.map(({ item, index }) => (
            <div
              key={`${item.idx}:${index}`}
              data-index={item.startNo[side] - 1 + index}
              className={cn("absolute inset-x-0 flex", item.decided && involves(item, side) && "opacity-60")}
              style={{ top: rowOf({ item, index }) * LINE_H, height: LINE_H }}
            >
              <SideLine item={item} side={side} index={index} lang={lang} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
