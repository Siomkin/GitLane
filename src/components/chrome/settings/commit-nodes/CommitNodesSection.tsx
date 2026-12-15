// Commit nodes settings card: toggles commit icons/avatars, selects the local
// procedural avatar style (with live 4x2 style preview grid once a procedural
// style is active), and configures the optional global avatar seed.

import { useTranslation } from "react-i18next";
import { isDiceBearStyle, sanitizeCommitAvatarStyle } from "@/lib/commitAvatars";
import { identityColor } from "@/lib/identityColor";
import { initials } from "@/lib/ui";
import { useIdentities } from "@/store/identities";
import { useUi } from "@/store/ui";
import { SectionLabel, SettingsSwitch } from "@/components/chrome/settings/controls";
import { AvatarSeedControl } from "./AvatarSeedControl";
import { AvatarStyleControl } from "./AvatarStyleControl";
import type { PreviewIdentity } from "./types";

const FALLBACK_EMAIL = "alice@example.com";
const FALLBACK_NAME = "Alice Rivera";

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
  const preview: PreviewIdentity = {
    email: previewEmail,
    name: previewName,
    initials: initials(previewName),
    color: identityColor(previewEmail, identityColors),
  };

  const proceduralActive = isDiceBearStyle(commitAvatarStyle);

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

        <AvatarStyleControl
          showCommitNodeIcons={showCommitNodeIcons}
          commitAvatarStyle={commitAvatarStyle}
          proceduralActive={proceduralActive}
          preview={preview}
          onSelectStyle={setCommitAvatarStyle}
        />

        <div className="my-3.5 border-t border-black/[0.08] dark:border-white/[0.08]" />

        <AvatarSeedControl
          showCommitNodeIcons={showCommitNodeIcons}
          proceduralActive={proceduralActive}
          commitAvatarSeed={commitAvatarSeed}
          onChangeSeed={setCommitAvatarSeed}
          onOpenIdentities={() => setSettingsTab("identities")}
        />
      </div>
    </div>
  );
}
