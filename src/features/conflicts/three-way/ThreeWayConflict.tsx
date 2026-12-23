// The three-way merge view: Yours | Result | Theirs. All columns sit in one
// vertical scroller with one virtualizer, so they cannot drift apart; each
// column scrolls sideways on its own.

import { useEffect, useImperativeHandle, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { EditIcon } from "@/components/ui/icons";
import { useVirtualRows } from "@/hooks/useVirtualRows";
import { cn } from "@/lib/cn";
import { languageForPath } from "@/lib/highlight";
import { Gutter } from "./Gutter";
import type { LayoutItem, ThreeWayLayout } from "./layout";
import { ResultPane, type ResultActions } from "./ResultPane";
import { SidePane } from "./SidePane";
import { COLUMNS, LINE_H, type Side } from "./styles";

/** Scrolls a row to the middle of the view. */
export type RevealRow = (row: number) => void;

const rowHeight = () => LINE_H;
const rowKey = (index: number) => String(index);

const SideTitle = ({ side, sub }: { side: Side; sub: string }) => {
  const { t } = useTranslation("conflicts");
  const ours = side === "ours";
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-2 px-2.5",
        ours ? "bg-[var(--accent-soft)] text-[color:var(--accent)]" : "bg-[var(--theirs-soft)] text-[color:var(--theirs)]",
      )}
    >
      <span
        className={cn(
          "grid h-4 w-4 shrink-0 place-items-center rounded text-[10px] font-bold",
          ours ? "bg-[var(--accent)] text-white" : "bg-[var(--theirs)] text-[color:var(--bg)]",
        )}
      >
        {ours ? "A" : "B"}
      </span>
      <span className="shrink-0 text-[11px] font-semibold">{t(ours ? "threeWay.yours" : "threeWay.theirs")}</span>
      <span className="truncate font-mono text-[10.5px] opacity-80">{sub}</span>
    </div>
  );
};

export const ThreeWayConflict = ({
  path,
  layout,
  oursSub,
  theirsSub,
  unresolved,
  total,
  actions,
  onFocusConflict,
  revealRef,
}: {
  path: string;
  layout: ThreeWayLayout;
  oursSub: string;
  theirsSub: string;
  /** Conflicts left, and all of them. */
  unresolved: number;
  total: number;
  actions: ResultActions;
  /** The user put the caret in this conflict (1-based). */
  onFocusConflict: (conflictNo: number) => void;
  revealRef: RefObject<RevealRow | null>;
}) => {
  const { t } = useTranslation("conflicts");
  const bodyRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualRows(bodyRef, layout.rows, rowHeight, rowKey);
  useImperativeHandle(revealRef, () => (row) => virtualizer.scrollToIndex(row, { align: "center" }), [virtualizer]);

  // On open, land on the first conflict still to resolve. Captured once per
  // mounted file: a refresh that re-derives the rows must not move the user.
  const [landing] = useState(
    () => layout.items.find((i) => i.conflictNo && !i.decided) ?? layout.items.find((i) => i.conflictNo),
  );
  const land = useRef({ virtualizer, onFocusConflict });
  land.current = { virtualizer, onFocusConflict };
  useEffect(() => {
    if (!landing?.conflictNo) return;
    land.current.onFocusConflict(landing.conflictNo);
    const raf = requestAnimationFrame(() => land.current.virtualizer.scrollToIndex(landing.top, { align: "center" }));
    return () => cancelAnimationFrame(raf);
  }, [landing]);

  const mounted = virtualizer.getVirtualItems();
  const first = mounted[0]?.index ?? 0;
  const last = mounted[mounted.length - 1]?.index ?? -1;
  const visible = layout.items.filter((item) => item.top <= last && item.top + item.height > first);
  const lang = languageForPath(path);
  const pane = { layout, visible, first, last, lang };
  const focusItem = (item: LayoutItem) => item.conflictNo && onFocusConflict(item.conflictNo);

  return (
    <div className="min-h-0 flex-1 overflow-auto" data-testid="three-way">
      <div className="min-w-[720px]">
        <div className={cn(COLUMNS, "sticky top-0 z-10 h-7 border-b border-black/5 bg-white dark:border-white/5 dark:bg-neutral-800")}>
          <SideTitle side="ours" sub={oursSub} />
          <span />
          <div className="flex min-w-0 items-center gap-2 px-2.5 text-neutral-500 dark:text-neutral-400">
            <EditIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-200">{t("threeWay.result")}</span>
            <span className="truncate text-[10.5px]">{t("threeWay.editable")}</span>
            {total > 0 && (
              <span
                className={cn(
                  "ml-auto shrink-0 rounded px-1.5 text-[10px] font-semibold leading-4",
                  unresolved > 0
                    ? "bg-amber-400/20 text-amber-700 dark:text-amber-300"
                    : "bg-[var(--accent-soft)] text-[color:var(--accent)]",
                )}
              >
                {unresolved > 0 ? t("threeWay.unresolved", { count: unresolved }) : t("editor.status.resolved")}
              </span>
            )}
          </div>
          <span />
          <SideTitle side="theirs" sub={theirsSub} />
        </div>
        <div ref={bodyRef} className={COLUMNS}>
          <SidePane side="ours" {...pane} />
          <Gutter side="ours" layout={layout} visible={visible} actions={actions} />
          <ResultPane {...pane} total={total} actions={actions} onFocusItem={focusItem} />
          <Gutter side="theirs" layout={layout} visible={visible} actions={actions} />
          <SidePane side="theirs" {...pane} />
        </div>
      </div>
    </div>
  );
};
