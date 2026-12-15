import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";

export function AvatarSeedHint({
  showCommitNodeIcons,
  proceduralActive,
  onOpenIdentities,
}: {
  showCommitNodeIcons: boolean;
  proceduralActive: boolean;
  onOpenIdentities: () => void;
}) {
  const { t } = useTranslation("settings");
  if (!showCommitNodeIcons) {
    return <>{t("general.commitNodes.disabledIconsHint")}</>;
  }
  if (!proceduralActive) {
    return <>{t("general.commitNodes.initialsSeedHint")}</>;
  }
  return (
    <>
      {t("general.commitNodes.globalSeedHintBefore")}{" "}
      <button
        type="button"
        onClick={onOpenIdentities}
        className={cn("font-medium text-[color:var(--accent)] hover:underline", focusRing)}
      >
        {t("general.commitNodes.identitiesLink")}
      </button>
      .
    </>
  );
}
