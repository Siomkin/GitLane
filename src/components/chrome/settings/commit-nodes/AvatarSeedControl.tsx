import { useTranslation } from "react-i18next";
import { ShuffleIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { MAX_AVATAR_SEED_LENGTH, randomAvatarSeed } from "@/lib/commitAvatars";
import { focusRing } from "@/lib/ui";
import { AvatarSeedHint } from "./AvatarSeedHint";

const CONTROL_INPUT_CLS = cn(
  "h-8 min-w-0 flex-1 rounded-lg border border-black/10 bg-black/[0.02] px-2.5 text-xs text-neutral-800 placeholder:text-neutral-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-100 dark:placeholder:text-neutral-500",
  focusRing,
);

const ACTION_BUTTON_CLS = cn(
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-black/10 bg-black/[0.02] px-2.5 text-xs font-medium text-neutral-700 transition hover:bg-black/[0.05] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.08]",
  focusRing,
);

export function AvatarSeedControl({
  showCommitNodeIcons,
  proceduralActive,
  commitAvatarSeed,
  onChangeSeed,
  onOpenIdentities,
}: {
  showCommitNodeIcons: boolean;
  proceduralActive: boolean;
  commitAvatarSeed: string;
  onChangeSeed: (seed: string) => void;
  onOpenIdentities: () => void;
}) {
  const { t } = useTranslation("settings");
  const seedDisabled = !showCommitNodeIcons || !proceduralActive;
  const trimmedSeed = commitAvatarSeed.trim();

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <div
          className={cn(
            "text-[13px] font-semibold text-neutral-800 dark:text-neutral-100",
            seedDisabled && "opacity-50",
          )}
        >
          {t("general.commitNodes.avatarSeed")}
        </div>
        {!seedDisabled && trimmedSeed && (
          <span className="truncate font-mono text-[11px] text-neutral-400">
            email#{trimmedSeed}
          </span>
        )}
      </div>

      <div className="mt-2 flex items-center gap-2">
        <input
          type="text"
          aria-label={t("general.commitNodes.avatarSeedAria")}
          value={commitAvatarSeed}
          maxLength={MAX_AVATAR_SEED_LENGTH}
          placeholder={t("general.commitNodes.avatarSeedPlaceholder")}
          disabled={seedDisabled}
          onChange={(event) => onChangeSeed(event.target.value)}
          className={CONTROL_INPUT_CLS}
        />
        <button
          type="button"
          disabled={seedDisabled}
          aria-label={t("general.commitNodes.randomizeSeedAria")}
          onClick={() => onChangeSeed(randomAvatarSeed())}
          className={ACTION_BUTTON_CLS}
        >
          <ShuffleIcon className="h-3.5 w-3.5" />
          {t("general.commitNodes.randomizeSeed")}
        </button>
        {!seedDisabled && commitAvatarSeed.length > 0 && (
          <button
            type="button"
            aria-label={t("general.commitNodes.clearSeedAria")}
            onClick={() => onChangeSeed("")}
            className={ACTION_BUTTON_CLS}
          >
            {t("general.commitNodes.clearSeed")}
          </button>
        )}
      </div>

      <div className="mt-2 text-[11.5px] leading-snug text-neutral-400">
        <AvatarSeedHint
          showCommitNodeIcons={showCommitNodeIcons}
          proceduralActive={proceduralActive}
          onOpenIdentities={onOpenIdentities}
        />
      </div>
    </div>
  );
}
