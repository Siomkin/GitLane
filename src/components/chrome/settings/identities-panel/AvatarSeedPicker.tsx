// Per-identity avatar seed override, edited from Settings → Identities.
// Writes `ui.identityAvatarSeeds[email]`, taking precedence over the global
// avatar seed for commits matching that normalized email across all surfaces.

import { useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import {
  MAX_AVATAR_SEED_LENGTH,
  randomAvatarSeed,
  resolveAvatarSeed,
  sanitizeCommitAvatarStyle,
} from "@/lib/commitAvatars";
import { identityColor } from "@/lib/identityColor";
import { focusRing, initials } from "@/lib/ui";
import { useCommitAvatarUri } from "@/hooks/useCommitAvatarUri";
import { useUi } from "@/store/ui";
import { useFixedPopover } from "@/features/changes/useFixedPopover";

function ShuffleIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M16 3h5v5" />
      <path d="M4 20L21 3" />
      <path d="M21 16v5h-5" />
      <path d="M15 15l6 6" />
      <path d="M4 4l5 5" />
    </svg>
  );
}

export function AvatarSeedPicker({ email, name }: { email: string; name?: string }) {
  const { t } = useTranslation("settings");
  const commitAvatarStyle = useUi((s) => sanitizeCommitAvatarStyle(s.commitAvatarStyle));
  const globalSeed = useUi((s) => s.commitAvatarSeed);
  const identityAvatarSeeds = useUi((s) => s.identityAvatarSeeds);
  const identityColors = useUi((s) => s.identityColors);
  const setIdentityAvatarSeed = useUi((s) => s.setIdentityAvatarSeed);
  const { ref, menuRef, open, menuStyle, toggle, close, portal } = useFixedPopover({
    align: "right",
    placement: "down",
  });

  const key = email.trim().toLowerCase();
  const currentSeed = identityAvatarSeeds[key] ?? "";
  const [draft, setDraft] = useState(currentSeed);
  const hasOverride = Boolean(currentSeed);
  const trimmedDraft = draft.trim();
  const hasDraftOverride = Boolean(trimmedDraft);
  const color = identityColor(email, identityColors);
  const avatarUrl = useCommitAvatarUri(email, name, open ? { overrideSeed: draft } : undefined);
  const fallbackInitials = initials(name || email);
  const effectiveSeed = resolveAvatarSeed(
    email,
    name,
    globalSeed,
    hasDraftOverride ? { [key]: trimmedDraft } : undefined,
  );
  const styleName = t(`general.commitNodes.styles.${commitAvatarStyle}`);

  const handleToggle = (event: MouseEvent<HTMLButtonElement>) => {
    if (!open) setDraft(currentSeed);
    toggle(event);
  };

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        title={t("identities.avatarSeed.title")}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[12px] font-medium transition",
          hasOverride
            ? "border-[color:var(--accent)]/40 bg-[color:var(--accent)]/10 text-[color:var(--accent)] hover:bg-[color:var(--accent)]/15"
            : "border-black/10 text-neutral-600 hover:bg-black/[0.04] dark:border-white/[0.12] dark:text-neutral-300 dark:hover:bg-white/[0.06]",
          focusRing,
        )}
      >
        {hasOverride ? (
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full bg-[color:var(--accent)]"
          />
        ) : (
          <ShuffleIcon className="h-3.5 w-3.5 shrink-0 opacity-75" />
        )}
        {t("identities.avatarSeed.button")}
      </button>

      {portal(() => (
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
            <span className="truncate font-mono text-[11px] text-neutral-400">{key}</span>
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
                {hasDraftOverride
                  ? t("identities.avatarSeed.customActive")
                  : globalSeed.trim()
                    ? t("identities.avatarSeed.inheritingGlobal")
                    : t("identities.avatarSeed.usingEmailDefault")}
              </div>
              <div
                className={cn(
                  "mt-0.5 truncate font-mono text-[11px]",
                  hasDraftOverride
                    ? "text-[color:var(--accent)]"
                    : "text-neutral-400",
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
              onChange={(event) => {
                const next = event.target.value;
                setDraft(next);
                setIdentityAvatarSeed(email, next);
              }}
              className={cn(
                "h-8 min-w-0 flex-1 rounded-lg border border-black/10 bg-black/[0.02] px-2 text-xs text-neutral-800 placeholder:text-neutral-400 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-100 dark:placeholder:text-neutral-500",
                focusRing,
              )}
            />
            <button
              type="button"
              aria-label={t("identities.avatarSeed.randomizeAria")}
              onClick={() => {
                const next = randomAvatarSeed();
                setDraft(next);
                setIdentityAvatarSeed(email, next);
              }}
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
                onClick={() => {
                  setDraft("");
                  setIdentityAvatarSeed(email, null);
                  close();
                }}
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
      ))}
    </div>
  );
}
