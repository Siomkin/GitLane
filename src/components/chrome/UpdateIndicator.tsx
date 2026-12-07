// Titlebar update affordance — an accent-tinted download glyph with a dot badge,
// shown only while an update is pending (offered / downloading / ready). Clicking
// it opens the What's new dialog (release notes + install / skip / relaunch). The
// look mirrors the Titlebar entry in the Claude Design project; state comes from
// the `useUpdates` store.

import { useTranslation } from "react-i18next";
import { useUi } from "@/store/ui";
import { useUpdates, hasPendingUpdate } from "@/store/updates";
import { UpdateIcon } from "@/components/ui/icons";

export const UpdateIndicator = () => {
  const { t } = useTranslation("chrome");
  const status = useUpdates((s) => s.status);
  const newVersion = useUpdates((s) => s.newVersion);
  const pending = useUpdates(hasPendingUpdate);
  const openWhatsNew = useUi((s) => s.openWhatsNew);

  if (!pending) return null;

  const title =
    status === "ready"
      ? t("updateIndicator.ready")
      : status === "downloading"
        ? t("updateIndicator.downloading")
        : newVersion
          ? t("updateIndicator.availableVersion", { version: newVersion })
          : t("updateIndicator.available");

  return (
    <button type="button"
      onClick={openWhatsNew}
      title={title}
      aria-label={title}
      className="relative grid h-8 w-8 place-items-center rounded-lg text-[color:var(--accent)] hover:bg-[var(--accent-soft)]"
    >
      <UpdateIcon className="h-4 w-4" />
      <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[color:var(--accent)] ring-2 ring-neutral-100 dark:ring-neutral-900" />
    </button>
  );
};
