import { useTranslation } from "react-i18next";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import {
  COMMIT_AVATAR_STYLES,
  sanitizeCommitAvatarStyle,
  type CommitAvatarStyle,
} from "@/lib/commitAvatars";
import { focusRing } from "@/lib/ui";
import { useCommitAvatarUri } from "@/hooks/useCommitAvatarUri";
import { StylePreviewCard } from "./StylePreviewCard";
import type { PreviewIdentity } from "./types";

const CONTROL_SELECT_CLS = cn(
  "h-8 rounded-lg border border-black/10 bg-black/[0.02] pl-2.5 text-xs text-neutral-800 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-100",
  focusRing,
);

export function AvatarStyleControl({
  showCommitNodeIcons,
  commitAvatarStyle,
  proceduralActive,
  preview,
  onSelectStyle,
}: {
  showCommitNodeIcons: boolean;
  commitAvatarStyle: CommitAvatarStyle;
  proceduralActive: boolean;
  preview: PreviewIdentity;
  onSelectStyle: (style: CommitAvatarStyle) => void;
}) {
  const { t } = useTranslation("settings");
  const previewUri = useCommitAvatarUri(preview.email, preview.name, {
    enabled: showCommitNodeIcons,
  });

  return (
    <>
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
            style={{ background: preview.color }}
          >
            {showCommitNodeIcons &&
              (previewUri ? (
                <img src={previewUri} alt="" className="h-full w-full object-cover" />
              ) : (
                preview.initials
              ))}
          </span>
          <Select
            aria-label={t("general.commitNodes.avatarStyleAria")}
            value={commitAvatarStyle}
            disabled={!showCommitNodeIcons}
            onChange={(event) => onSelectStyle(sanitizeCommitAvatarStyle(event.target.value))}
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
        <div data-testid="commit-avatar-style-grid" className="mt-3 grid grid-cols-4 gap-2">
          {COMMIT_AVATAR_STYLES.map((style) => (
            <StylePreviewCard
              key={style}
              style={style}
              selected={commitAvatarStyle === style}
              email={preview.email}
              name={preview.name}
              color={preview.color}
              fallbackInitials={preview.initials}
              label={t(`general.commitNodes.styles.${style}`)}
              onSelect={() => onSelectStyle(style)}
            />
          ))}
        </div>
      )}
    </>
  );
}
