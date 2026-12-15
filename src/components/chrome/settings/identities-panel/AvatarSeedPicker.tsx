// Per-identity avatar seed override, edited from Settings → Identities.
// Writes `ui.identityAvatarSeeds[email]`, taking precedence over the global
// avatar seed for commits matching that normalized email across all surfaces.

import { useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { ShuffleIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import {
  randomAvatarSeed,
  resolveAvatarSeed,
  sanitizeCommitAvatarStyle,
} from "@/lib/commitAvatars";
import { identityColor } from "@/lib/identityColor";
import { focusRing, initials } from "@/lib/ui";
import { useCommitAvatarUri } from "@/hooks/useCommitAvatarUri";
import { useUi } from "@/store/ui";
import { useFixedPopover } from "@/features/changes/useFixedPopover";
import { AvatarSeedPopover } from "./AvatarSeedPopover";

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

  const handleToggle = (event: MouseEvent<HTMLButtonElement>) => {
    if (!open) setDraft(currentSeed);
    toggle(event);
  };

  const handleChangeDraft = (next: string) => {
    setDraft(next);
    setIdentityAvatarSeed(email, next);
  };

  const handleRandomize = () => {
    const next = randomAvatarSeed();
    setDraft(next);
    setIdentityAvatarSeed(email, next);
  };

  const handleReset = () => {
    setDraft("");
    setIdentityAvatarSeed(email, null);
    close();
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
        <AvatarSeedPopover
          menuRef={menuRef}
          menuStyle={menuStyle}
          normalizedEmail={key}
          color={color}
          avatarUrl={avatarUrl}
          fallbackInitials={fallbackInitials}
          draft={draft}
          hasOverride={hasOverride}
          hasDraftOverride={hasDraftOverride}
          hasGlobalSeed={Boolean(globalSeed.trim())}
          effectiveSeed={effectiveSeed}
          commitAvatarStyle={commitAvatarStyle}
          onChangeDraft={handleChangeDraft}
          onRandomize={handleRandomize}
          onReset={handleReset}
        />
      ))}
    </div>
  );
}
