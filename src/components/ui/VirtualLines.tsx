import { useCallback, useMemo, useRef, type ReactNode, type Ref } from "react";
import { useVirtualCopy } from "@/hooks/useVirtualCopy";
import { useVirtualRows } from "@/hooks/useVirtualRows";
import { cn } from "@/lib/cn";
import { widestLineIndex } from "@/lib/widestLine";

/** Up to this many lines are simply all mounted: a conflicted file can hold
 * hundreds of short runs, and each virtualizer listens to the scroll container. */
const MOUNT_ALL_MAX = 100;

const getItemKey = (index: number) => String(index);

/** Lays out the `mounted` lines of a `count`-line run at their fixed offsets.
 * The widest line is the one row in normal flow: it keeps the sideways scroll
 * width steady and gives every other row (and its background) the same width. */
export function MountedLines({
  ref,
  count,
  lineHeight,
  mounted,
  widest,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  count: number;
  lineHeight: number;
  mounted: number[];
  widest?: number;
  children: (index: number) => ReactNode;
}) {
  // Kept in line order, so selecting text across rows copies it in order.
  const indices = [...new Set(widest === undefined ? mounted : [widest, ...mounted])]
    // The virtualizer can trail a run that just got shorter by one render.
    .filter((index) => index < count)
    .sort((a, b) => a - b);
  return (
    <div ref={ref} className="relative w-max min-w-full" style={{ height: count * lineHeight }}>
      {indices.map((index) => (
        <div
          key={index}
          data-index={index}
          className={cn(index === widest ? "relative" : "absolute inset-x-0")}
          style={{ top: index * lineHeight, height: lineHeight }}
        >
          {children(index)}
        </div>
      ))}
    </div>
  );
}

interface VirtualLinesProps {
  /** The text of each line, used to find the widest one. */
  lines: string[];
  /** Every line is one unwrapped row of this height, in px. */
  lineHeight: number;
  tabSize?: number;
  /** Lines that stay mounted wherever the viewport is, e.g. scroll targets. */
  keep?: number[];
  children: (index: number) => ReactNode;
}

/** Code lines inside a scroll container they do not own. Only the ones near the
 * viewport are mounted, plus the widest line and any in `keep`. Copying gives
 * every selected line, mounted or not. */
export function VirtualLines(props: VirtualLinesProps) {
  const { lines, tabSize } = props;
  const widest = useMemo(() => widestLineIndex(lines, tabSize), [lines, tabSize]);
  const Lines = lines.length > MOUNT_ALL_MAX ? WindowedLines : AllLines;
  return <Lines {...props} widest={widest} />;
}

type LinesProps = VirtualLinesProps & { widest: number };

function AllLines({ lines, lineHeight, widest, children }: LinesProps) {
  const listRef = useRef<HTMLDivElement>(null);
  useVirtualCopy(listRef, lines.length, useCallback((index) => lines[index] ?? "", [lines]));
  return (
    <MountedLines
      ref={listRef}
      count={lines.length}
      lineHeight={lineHeight}
      mounted={lines.map((_, index) => index)}
      widest={widest}
    >
      {children}
    </MountedLines>
  );
}

function WindowedLines({ lines, lineHeight, keep = [], widest, children }: LinesProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const estimateSize = useCallback(() => lineHeight, [lineHeight]);
  const selected = useVirtualCopy(listRef, lines.length, useCallback((index) => lines[index] ?? "", [lines]));
  const virtualizer = useVirtualRows(listRef, lines.length, estimateSize, getItemKey, [...keep, ...selected]);
  return (
    <MountedLines
      ref={listRef}
      count={lines.length}
      lineHeight={lineHeight}
      mounted={virtualizer.getVirtualItems().map((item) => item.index)}
      widest={widest}
    >
      {children}
    </MountedLines>
  );
}
