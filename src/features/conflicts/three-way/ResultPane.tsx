// The Result column. Every block is a transparent <textarea> over the same
// highlighted rows the side columns use, so any line can be typed over: native
// <textarea> glyphs can't be colored per token.

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CodeTokens } from "@/components/ui/CodeTokens";
import { cn } from "@/lib/cn";
import type { Language } from "@/lib/highlight";
import type { WholeDecision } from "@/features/conflicts/conflictModel";
import { erasesBlankLine, isOneSided, typedLines } from "./blockEdits";
import type { LayoutItem, ThreeWayLayout } from "./layout";
import { stripCr } from "./lineDiff";
import { CODE_BOX, LINE_H, NUM, NUM_W, resultTint } from "./styles";

export interface ResultActions {
  onDecide: (regionIdx: number, decision: WholeDecision) => void;
  onApply: (item: LayoutItem) => void;
  onIgnore: (item: LayoutItem) => void;
  onUndo: (item: LayoutItem) => void;
  onEdit: (item: LayoutItem, lines: string[]) => void;
}

const CHIP =
  "h-4 shrink-0 rounded border border-black/10 px-1.5 text-[10px] font-semibold leading-none text-neutral-500 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5";

const BlockBar = ({ item, total, actions }: { item: LayoutItem; total: number; actions: ResultActions }) => {
  const { t } = useTranslation("conflicts");
  const { decided, rewrite, choice, conflictNo } = item;
  const how = choice?.kind === "whole" ? choice.decision : "custom";
  const auto = choice?.kind === "whole" ? choice.auto : undefined;
  const why = auto === "same" ? "same" : how === "theirs" ? "oursReformatted" : "theirsReformatted";
  const taken = { number: conflictNo, how: t(`threeWay.how.${how}`) };
  const label = rewrite
    ? t("threeWay.rewrittenFile")
    : decided
      ? auto
        ? t("threeWay.autoResolved", { ...taken, why: t(`threeWay.auto.${why}`) })
        : t("threeWay.conflictResolved", taken)
      : t(item.block.base ? "threeWay.conflictOpen" : "threeWay.conflictOpenNoBase", { number: conflictNo, total });
  return (
    <div
      className={cn(
        "sticky left-0 flex h-5 w-[100cqw] max-w-full items-center gap-2 px-2 font-sans text-[11px] font-semibold",
        decided ? "text-sky-700 dark:text-sky-300" : "text-amber-700 dark:text-amber-300",
      )}
    >
      <span className="truncate" title={auto && label}>
        {label}
      </span>
      <span className="ml-auto flex gap-1">
        {!decided && (
          <button type="button" className={CHIP} onClick={() => actions.onDecide(item.block.regionIdx, "both")}>
            {t("threeWay.both")}
          </button>
        )}
        {decided && (
          <button type="button" className={CHIP} onClick={() => actions.onUndo(item)}>
            {t("threeWay.undo")}
          </button>
        )}
      </span>
    </div>
  );
};

/** Stands in for lines only one side added, until they are applied. */
const PendingAddition = ({ item, actions }: { item: LayoutItem; actions: ResultActions }) => {
  const { t } = useTranslation("conflicts");
  const left = item.block.kind === "left";
  return (
    <div
      className={cn(
        "sticky left-0 flex h-full w-[100cqw] items-center justify-between gap-2 px-2 font-sans text-[11px]",
        left ? "text-[color:var(--accent)]" : "flex-row-reverse text-[color:var(--theirs)]",
      )}
    >
      <span className="truncate">
        {t(left ? "threeWay.pendingOurs" : "threeWay.pendingTheirs", { count: item.block.merged.length })}
      </span>
      <button
        type="button"
        onClick={() => actions.onApply(item)}
        className={cn(
          "h-4 shrink-0 rounded px-1.5 text-[10px] font-semibold leading-none hover:brightness-95",
          left ? "bg-[var(--accent-soft)]" : "bg-[var(--theirs-soft)]",
        )}
      >
        {t("threeWay.apply")}
      </button>
    </div>
  );
};

const ResultBlock = ({
  item,
  first,
  last,
  lang,
  total,
  actions,
  onFocus,
  onBlur,
}: {
  item: LayoutItem;
  first: number;
  last: number;
  lang: Language;
  total: number;
  actions: ResultActions;
  onFocus: () => void;
  onBlur: () => void;
}) => {
  const { t } = useTranslation("conflicts");
  const { result, header, conflictNo } = item;
  const text = useMemo(() => result.map(stripCr).join("\n"), [result]);
  const start = item.top + header;
  const from = Math.max(0, first - start);
  const to = Math.min(result.length, last - start + 1);
  const conflict = item.block.kind === "conflict";
  // Typing over a change nobody decided on would silently reject it.
  const pending = isOneSided(item.block) && !item.decided;
  // Nothing to type into where a side's deletion was taken.
  const editable = result.length > 0 || conflict || item.rewrite || item.edit?.kind === "custom";
  return (
    <div
      className={cn("absolute inset-x-0 box-border", resultTint(item))}
      style={{ top: item.top * LINE_H, height: item.height * LINE_H }}
    >
      {header === 1 && <BlockBar item={item} total={total} actions={actions} />}
      {item.placeholder ? (
        <PendingAddition item={item} actions={actions} />
      ) : (
        <div className="absolute inset-x-0" style={{ top: header * LINE_H }}>
          {Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i).map((i) => (
            <div key={i} aria-hidden className="absolute inset-x-0 flex" style={{ top: i * LINE_H, height: LINE_H }}>
              <span className={NUM} style={{ width: NUM_W }}>
                {item.startNo.result + i}
              </span>
              <CodeTokens content={stripCr(result[i])} lang={lang} />
            </div>
          ))}
          {editable && (
            <textarea
              value={text}
              rows={1}
              wrap="off"
              spellCheck={false}
              onFocus={onFocus}
              onBlur={onBlur}
              readOnly={pending}
              title={pending ? t("threeWay.decideFirst") : undefined}
              onChange={(e) => actions.onEdit(item, typedLines(e.target.value, result))}
              onKeyDown={(e) => {
                if (pending || !erasesBlankLine(e.key, result)) return;
                e.preventDefault();
                actions.onEdit(item, []);
              }}
              placeholder={conflict ? t("threeWay.typeResult") : undefined}
              aria-label={
                conflict
                  ? t("threeWay.conflictAria", { number: conflictNo })
                  : t("threeWay.linesAria", {
                      from: item.startNo.result,
                      to: item.startNo.result + Math.max(result.length, 1) - 1,
                    })
              }
              className="absolute right-0 top-0 block resize-none overflow-hidden whitespace-pre border-0 bg-transparent p-0 text-transparent caret-neutral-800 outline-none placeholder:text-neutral-400 focus:bg-sky-500/[0.05] dark:caret-neutral-100"
              style={{ ...CODE_BOX, left: NUM_W, height: Math.max(result.length, 1) * LINE_H, width: `calc(100% - ${NUM_W}px)` }}
            />
          )}
        </div>
      )}
    </div>
  );
};

export const ResultPane = ({
  layout,
  visible,
  first,
  last,
  lang,
  total,
  actions,
  onFocusItem,
}: {
  layout: ThreeWayLayout;
  visible: LayoutItem[];
  first: number;
  last: number;
  lang: Language;
  total: number;
  actions: ResultActions;
  onFocusItem: (item: LayoutItem) => void;
}) => {
  // The block being typed in stays mounted, or scrolling away drops the caret.
  const [focused, setFocused] = useState<number | null>(null);
  const shown = visible.some((item) => item.idx === focused)
    ? visible
    : layout.items.filter((item) => item.idx === focused || visible.includes(item));
  return (
    <div className="overflow-x-auto overflow-y-hidden border-x border-black/5 [container-type:inline-size] dark:border-white/5" data-side="result">
      <div className="relative w-max min-w-full" style={{ ...CODE_BOX, height: layout.rows * LINE_H }}>
        <div aria-hidden className="invisible h-0 whitespace-pre pr-8" style={{ paddingLeft: NUM_W }}>
          {stripCr(layout.widest.result)}
        </div>
        {shown.map((item) => (
          <ResultBlock
            key={item.idx}
            item={item}
            first={first}
            last={last}
            lang={lang}
            total={total}
            actions={actions}
            onFocus={() => {
              setFocused(item.idx);
              onFocusItem(item);
            }}
            onBlur={() => setFocused(null)}
          />
        ))}
      </div>
    </div>
  );
};
