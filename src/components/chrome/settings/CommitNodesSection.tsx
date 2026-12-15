// Commit nodes settings card: toggles commit icons/avatars, selects the local
// procedural avatar style (with live 4x2 style preview grid once a procedural
// style is active), and configures the optional global avatar seed.

import { useTranslation } from "react-i18next";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import {
  COMMIT_AVATAR_STYLES,
  MAX_AVATAR_SEED_LENGTH,
  isDiceBearStyle,
  randomAvatarSeed,
  sanitizeCommitAvatarStyle,
  type CommitAvatarStyle,
} from "@/lib/commitAvatars";
import { identityColor } from "@/lib/identityColor";
import { focusRing, initials } from "@/lib/ui";
import { useCommitAvatarUri } from "@/hooks/useCommitAvatarUri";
import { useIdentities } from "@/store/identities";
import { useUi } from "@/store/ui";
import { SectionLabel, SettingsSwitch } from "./controls";

const FALLBACK_EMAIL = "alice@example.com";
const FALLBACK_NAME = "Alice Rivera";

const CONTROL_SELECT_CLS = cn(
  "h-8 rounded-lg border border-black/10 bg-black/[0.02] pl-2.5 text-xs text-neutral-800 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-100",
  focusRing,
);

const CONTROL_INPUT_CLS = cn(
  "h-8 min-w-0 flex-1 rounded-lg border border-black/10 bg-black/[0.02] px-2.5 text-xs text-neutral-800 placeholder:text-neutral-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-100 dark:placeholder:text-neutral-500",
  focusRing,
);

const ACTION_BUTTON_CLS = cn(
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-black/10 bg-black/[0.02] px-2.5 text-xs font-medium text-neutral-700 transition hover:bg-black/[0.05] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.08]",
  focusRing,
);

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

function StylePreviewCard({
  style,
  selected,
  email,
  name,
  color,
  fallbackInitials,
  label,
  onSelect,
}: {
  style: CommitAvatarStyle;
  selected: boolean;
  email: string;
  name: string;
  color: string;
  fallbackInitials: string;
  label: string;
  onSelect: () => void;
}) {
  const uri = useCommitAvatarUri(email, name, { style });
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-center transition",
        selected
          ? "border-[color:var(--accent)] bg-[color:var(--accent)]/10 text-neutral-900 dark:text-white"
          : "border-black/10 bg-black/[0.02] text-neutral-600 hover:bg-black/[0.04] dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-300 dark:hover:bg-white/[0.06]",
        focusRing,
      )}
    >
      <span
        aria-hidden="true"
        className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full text-[11px] font-bold text-white ring-1 ring-black/10 dark:ring-white/15"
        style={{ background: color }}
      >
        {uri ? (
          <img src={uri} alt="" className="h-full w-full object-cover" />
        ) : (
          fallbackInitials
        )}
      </span>
      <span className="truncate text-[11.5px] font-medium">{label}</span>
    </button>
  );
}

export function CommitNodesSection() {
  const { t } = useTranslation("settings");
  const showCommitNodeIcons = useUi((s) => s.showCommitNodeIcons);
  const setShowCommitNodeIcons = useUi((s) => s.setShowCommitNodeIcons);
  const commitAvatarStyle = useUi((s) => sanitizeCommitAvatarStyle(s.commitAvatarStyle));
  const setCommitAvatarStyle = useUi((s) => s.setCommitAvatarStyle);
  const commitAvatarSeed = useUi((s) => s.commitAvatarSeed);
  const setCommitAvatarSeed = useUi((s) => s.setCommitAvatarSeed);
  const identityColors = useUi((s) => s.identityColors);
  const setSettingsTab = useUi((s) => s.setSettingsTab);
  const defaultIdentity = useIdentities((s) => s.defaultIdentity);

  const previewEmail = defaultIdentity?.email?.trim() || FALLBACK_EMAIL;
  const previewName = defaultIdentity?.name?.trim() || FALLBACK_NAME;
  const previewInitials = initials(previewName);
  const previewColor = identityColor(previewEmail, identityColors);
  const previewUri = useCommitAvatarUri(previewEmail, previewName, {
    enabled: showCommitNodeIcons,
  });

  const proceduralActive = isDiceBearStyle(commitAvatarStyle);
  const seedDisabled = !showCommitNodeIcons || !proceduralActive;
  const trimmedSeed = commitAvatarSeed.trim();

  return (
    <div className="mb-6">
      <SectionLabel>{t("general.commitNodes.section")}</SectionLabel>
      <div className="max-w-[540px] rounded-xl border border-black/10 p-3.5 dark:border-white/10">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
              {t("general.commitNodes.title")}
            </div>
            <div className="mt-0.5 text-[11.5px] text-neutral-400">
              {t("general.commitNodes.description")}
            </div>
          </div>
          <SettingsSwitch
            checked={showCommitNodeIcons}
            ariaLabel={t("general.commitNodes.ariaLabel")}
            onChange={setShowCommitNodeIcons}
          />
        </div>

        <div className="my-3.5 border-t border-black/[0.08] dark:border-white/[0.08]" />

        <div className="flex items-center justify-between gap-4">
          <div className={cn("min-w-0", !showCommitNodeIcons && "opacity-50")}>
            <div className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
              {t("general.commitNodes.avatarStyle")}
            </div>
            <div className="mt-0.5 text-[11.5px] text-neutral-400">
              {t("general.commitNodes.avatarStyleDescription")}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span
              data-testid="commit-avatar-style-preview"
              aria-hidden="true"
              className={cn(
                "grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full text-[10px] font-bold text-white ring-1 ring-black/10 dark:ring-white/15",
                !showCommitNodeIcons && "opacity-45",
              )}
              style={{ background: previewColor }}
            >
              {showCommitNodeIcons ? (
                previewUri ? (
                  <img src={previewUri} alt="" className="h-full w-full object-cover" />
                ) : (
                  previewInitials
                )
              ) : null}
            </span>
            <Select
              aria-label={t("general.commitNodes.avatarStyleAria")}
              value={commitAvatarStyle}
              disabled={!showCommitNodeIcons}
              onChange={(event) =>
                setCommitAvatarStyle(sanitizeCommitAvatarStyle(event.target.value))
              }
              className={CONTROL_SELECT_CLS}
            >
              {COMMIT_AVATAR_STYLES.map((style) => (
                <option key={style} value={style} className="dark:bg-neutral-900">
                  {t(`general.commitNodes.styles.${style}`)}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {showCommitNodeIcons && proceduralActive && (
          <div
            data-testid="commit-avatar-style-grid"
            className="mt-3 grid grid-cols-4 gap-2"
          >
            {COMMIT_AVATAR_STYLES.map((style) => (
              <StylePreviewCard
                key={style}
                style={style}
                selected={commitAvatarStyle === style}
                email={previewEmail}
                name={previewName}
                color={previewColor}
                fallbackInitials={previewInitials}
                label={t(`general.commitNodes.styles.${style}`)}
                onSelect={() => setCommitAvatarStyle(style)}
              />
            ))}
          </div>
        )}

        <div className="my-3.5 border-t border-black/[0.08] dark:border-white/[0.08]" />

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
              onChange={(event) => setCommitAvatarSeed(event.target.value)}
              className={CONTROL_INPUT_CLS}
            />
            <button
              type="button"
              disabled={seedDisabled}
              aria-label={t("general.commitNodes.randomizeSeedAria")}
              onClick={() => setCommitAvatarSeed(randomAvatarSeed())}
              className={ACTION_BUTTON_CLS}
            >
              <ShuffleIcon className="h-3.5 w-3.5" />
              {t("general.commitNodes.randomizeSeed")}
            </button>
            {!seedDisabled && commitAvatarSeed.length > 0 && (
              <button
                type="button"
                aria-label={t("general.commitNodes.clearSeedAria")}
                onClick={() => setCommitAvatarSeed("")}
                className={ACTION_BUTTON_CLS}
              >
                {t("general.commitNodes.clearSeed")}
              </button>
            )}
          </div>

          <div className="mt-2 text-[11.5px] leading-snug text-neutral-400">
            {!showCommitNodeIcons ? (
              t("general.commitNodes.disabledIconsHint")
            ) : !proceduralActive ? (
              t("general.commitNodes.initialsSeedHint")
            ) : (
              <>
                {t("general.commitNodes.globalSeedHintBefore")}{" "}
                <button
                  type="button"
                  onClick={() => setSettingsTab("identities")}
                  className={cn(
                    "font-medium text-[color:var(--accent)] hover:underline",
                    focusRing,
                  )}
                >
                  {t("general.commitNodes.identitiesLink")}
                </button>
                .
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
