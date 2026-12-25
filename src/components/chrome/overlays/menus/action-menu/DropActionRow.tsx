import type { ComponentType, ReactNode, SVGProps } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { MenuItem } from "@/components/ui/menu";
import type { GraphActionKind } from "@/lib/graphActions";
import { ChevronRightIcon, FastForwardIcon, MergeIcon, RebaseIcon, ResetIcon } from "@/components/ui/icons";
import { middleEllipsis } from "@/components/chrome/overlays/dialogs/impactLines";

type LookKey = "fastForward" | "merge" | "rebase" | "reset";
type Look = { verbKey: LookKey; Icon: ComponentType<SVGProps<SVGSVGElement>>; tile: string };

const LOOKS: Record<string, Look> = {
  "fast-forward": { verbKey: "fastForward", Icon: FastForwardIcon, tile: "bg-[var(--nf-success-soft)] text-[color:var(--nf-success)]" },
  merge: { verbKey: "merge", Icon: MergeIcon, tile: "bg-[var(--accent-soft)] text-[color:var(--accent)]" },
  rebase: { verbKey: "rebase", Icon: RebaseIcon, tile: "bg-[var(--nf-info-soft)] text-[color:var(--nf-info)]" },
  reset: { verbKey: "reset", Icon: ResetIcon, tile: "bg-[var(--nf-error-soft)] text-[color:var(--nf-error)]" },
};

/** `fast-forward-source` → the fast-forward look; the kind's last segment is the direction. */
const lookOf = (kind: GraphActionKind) => LOOKS[kind.slice(0, kind.lastIndexOf("-"))];

interface Props {
  kind: GraphActionKind;
  /** Full sentence naming both refs — the accessible name and tooltip. */
  label: string;
  sub: string;
  disabled: boolean;
  /** Visible short reason; `disabledReason` is the full one for assistive tech. */
  heldBy: string | null;
  disabledReason: string | null;
  onClick: () => void;
  /** The row expands in place into mode children instead of acting outright —
   * the reset verb: dropping offers soft/mixed/hard exactly as the right-click
   * menus' Reset submenu does. */
  expandable?: boolean;
  /** The expander's open state (only read when `expandable`). */
  expanded?: boolean;
  /** Outcome shown beside the verb, e.g. the merge dry run's conflict count. */
  badge?: ReactNode;
}

/** A drop-menu outcome: tone tile, the verb, and one line saying which side moves. */
export function DropActionRow({ kind, label, sub, disabled, heldBy, disabledReason, onClick, expandable, expanded, badge }: Props) {
  const { t } = useTranslation("navigation");
  const { verbKey, Icon, tile } = lookOf(kind);
  const verb = t(`menus.actionMenu.verbs.${verbKey}`);
  const reasonId = disabledReason ? `action-reason-${kind}` : undefined;
  const badgeId = badge ? `action-badge-${kind}` : undefined;
  const line =
    disabled && heldBy
      ? t("menus.actionMenu.heldInWorktree", { worktree: heldBy })
      : sub;
  return (
    <MenuItem
      closeOnClick={false}
      label={verb}
      disabled={disabled}
      aria-label={label}
      aria-describedby={[badgeId, reasonId].filter(Boolean).join(" ") || undefined}
      title={disabledReason ?? label}
      aria-haspopup={expandable ? "true" : undefined}
      aria-expanded={expandable ? !!expanded : undefined}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 px-2 py-[7px] text-left",
        expanded ? "rounded-none" : "rounded-lg",
        "data-highlighted:bg-black/5 dark:data-highlighted:bg-white/5",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <span aria-hidden className={cn("grid h-7 w-7 flex-none place-items-center rounded-lg", tile)}>
        <Icon className="h-4 w-4" />
      </span>
      <span className={cn("flex min-w-0 flex-col", !!badge && "flex-1")}>
        <span className="flex items-center justify-between gap-2 text-[13px] font-medium text-neutral-800 dark:text-neutral-100">
          {verb}
          {badge && <span id={badgeId} className="flex min-w-0">{badge}</span>}
        </span>
        {/* Only the counterpart rebase names a ref here; cut it in the middle like the chips. */}
        <span className="truncate text-[11.5px] text-neutral-500 dark:text-neutral-400">{middleEllipsis(line, 38)}</span>
      </span>
      {expandable && (
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "ml-auto h-3.5 w-3.5 flex-none text-neutral-400 transition-transform",
            expanded && "rotate-90",
          )}
        />
      )}
      {reasonId && (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      )}
    </MenuItem>
  );
}
