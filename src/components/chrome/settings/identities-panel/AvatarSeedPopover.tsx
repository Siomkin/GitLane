import type { CSSProperties, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ShuffleIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { MAX_AVATAR_SEED_LENGTH, type CommitAvatarStyle } from "@/lib/commitAvatars";
import { focusRing } from "@/lib/ui";

export function AvatarSeedPopover({
  menuRef,
  menuStyle,
  normalizedEmail,
  color,
  avatarUrl,
  fallbackInitials,
  draft,
  hasOverride,
  hasDraftOverride,
  hasGlobalSeed,
  effectiveSeed,
  commitAvatarStyle,
  onChangeDraft,
  onRandomize,
  onReset,
}: {
  menuRef: RefObject<HTMLDivElement | null>;
  menuStyle?: CSSProperties;
  normalizedEmail: string;
  color: string;
  avatarUrl: string | null;
  fallbackInitials: string;
  draft: string;
  hasOverride: boolean;
  hasDraftOverride: boolean;
  hasGlobalSeed: boolean;
  effectiveSeed: string;
  commitAvatarStyle: CommitAvatarStyle;
  onChangeDraft: (next: string) => void;
  onRandomize: () => void;
  onReset: () => void;
}) {
  const { t } = useTranslation("settings");
  const styleName = t(`general.commitNodes.styles.${commitAvatarStyle}`);

  const statusLabel = hasDraftOverride
    ? t("identities.avatarSeed.customActive")
    : hasGlobalSeed
      ? t("identities.avatarSeed.inheritingGlobal")
      : t("identities.avatarSeed.usingEmailDefault");

  return (
    <div
      ref={menuRef}
      style={menuStyle}
      // Above the Settings modal (z-[80]); stop mousedown propagation so
      // clicks inside the portaled popover don't dismiss the modal.
      onMouseDown={(event) => event.stopPropagation()}
      className="fixed z-[90] w-[280px] rounded-xl border border-black/10 bg-white p-3 shadow-[0_18px_44px_-8px_rgba(0,0,0,0.28)] dark:border-white/10 dark:bg-neutral-900"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
          {t("identities.avatarSeed.title")}
        </span>
        <span className="truncate font-mono text-[11px] text-neutral-400">{normalizedEmail}</span>
      </div>

      <div className="mb-3 flex items-center gap-2.5 rounded-lg border border-black/[0.08] bg-black/[0.02] p-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
        <span
          data-testid="avatar-seed-preview"
          className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full text-xs font-semibold text-white ring-1 ring-black/10 dark:ring-white/15"
          style={{ background: color }}
        >
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            fallbackInitials
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] font-semibold text-neutral-800 dark:text-neutral-100">
            {statusLabel}
          </div>
          <div
            className={cn(
              "mt-0.5 truncate font-mono text-[11px]",
              hasDraftOverride ? "text-[color:var(--accent)]" : "text-neutral-400",
            )}
          >
            {effectiveSeed}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          aria-label={t("identities.avatarSeed.inputAria")}
          value={draft}
          maxLength={MAX_AVATAR_SEED_LENGTH}
          placeholder={t("identities.avatarSeed.placeholder")}
          onChange={(event) => onChangeDraft(event.target.value)}
          className={cn(
            "h-8 min-w-0 flex-1 rounded-lg border border-black/10 bg-black/[0.02] px-2 text-xs text-neutral-800 placeholder:text-neutral-400 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-100 dark:placeholder:text-neutral-500",
            focusRing,
          )}
        />
        <button
          type="button"
          aria-label={t("identities.avatarSeed.randomizeAria")}
          onClick={onRandomize}
          className={cn(
            "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-black/10 bg-black/[0.02] px-2.5 text-xs font-medium text-neutral-700 transition hover:bg-black/[0.05] dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.08]",
            focusRing,
          )}
        >
          <ShuffleIcon className="h-3.5 w-3.5" />
          {t("identities.avatarSeed.randomize")}
        </button>
      </div>

      {commitAvatarStyle === "initials" && (
        <div className="mt-2.5 rounded-lg border border-blue-500/20 bg-blue-500/10 px-2.5 py-2 text-[11px] leading-snug text-blue-700 dark:text-blue-300">
          {t("identities.avatarSeed.initialsNote")}
        </div>
      )}

      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
        {hasOverride ? (
          <button
            type="button"
            onClick={onReset}
            className="text-neutral-400 underline-offset-2 hover:text-neutral-600 hover:underline dark:hover:text-neutral-200"
          >
            {t("identities.avatarSeed.resetToDefault")}
          </button>
        ) : (
          <span />
        )}
        <span className="text-neutral-400">
          {t("identities.avatarSeed.styleLabel", { style: styleName })}
        </span>
      </div>
    </div>
  );
}
