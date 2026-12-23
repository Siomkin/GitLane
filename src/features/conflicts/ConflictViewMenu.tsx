// Picks how the open file is edited: a compact menu like the title bar's
// appearance picker, but with names, since layout icons don't explain themselves.

import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon, ChevronDownIcon } from "@/components/ui/icons";
import { useDismiss } from "@/hooks/useDismiss";
import { cn } from "@/lib/cn";
import { CONFLICT_VIEWS, focusRing, type ConflictView } from "@/lib/ui";

const LABEL = {
  "three-way": "editor.mode.threeWay",
  split: "editor.mode.split",
  inline: "editor.mode.inline",
} as const satisfies Record<ConflictView, string>;

/** The panes of each view inside the same outline. */
const PANES: Record<ConflictView, string> = {
  "three-way": "M9 4v16M15 4v16",
  split: "M3 13h18M12 4v9",
  inline: "M3 9.3h18M3 14.7h18",
};

const ViewIcon = ({ view }: { view: ConflictView }) => (
  <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5 shrink-0">
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d={PANES[view]} />
  </svg>
);

export const ConflictViewMenu = ({
  view,
  onChange,
}: {
  view: ConflictView;
  onChange: (view: ConflictView) => void;
}) => {
  const { t } = useTranslation("conflicts");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useDismiss(open, (reason) => (reason === "escape" ? close() : setOpen(false)), ref);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={t("editor.mode.label")}
        aria-label={`${t("editor.mode.label")}: ${t(LABEL[view])}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "flex h-7 items-center gap-1.5 rounded-md border border-black/10 px-2 text-[12px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
          open && "bg-black/5 dark:bg-white/5",
          focusRing,
        )}
      >
        <ViewIcon view={view} />
        {t(LABEL[view])}
        <ChevronDownIcon className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t("editor.mode.label")}
          className="absolute right-0 top-8 z-30 min-w-40 rounded-lg border border-[var(--border2)] bg-[var(--bg)] p-1 shadow-[var(--shadow-pop)] dark:bg-[var(--elev)]"
        >
          {CONFLICT_VIEWS.map((option) => (
            <button
              key={option}
              type="button"
              role="menuitemradio"
              aria-checked={option === view}
              onClick={() => {
                onChange(option);
                close();
              }}
              className={cn(
                "flex h-7 w-full items-center gap-2 whitespace-nowrap rounded-md px-2 text-left text-[12px] hover:bg-black/5 dark:hover:bg-white/5",
                option === view ? "font-medium text-[color:var(--accent)]" : "text-neutral-600 dark:text-neutral-300",
                focusRing,
              )}
            >
              <ViewIcon view={option} />
              <span className="flex-1">{t(LABEL[option])}</span>
              {option === view && <CheckIcon className="h-3 w-3" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
