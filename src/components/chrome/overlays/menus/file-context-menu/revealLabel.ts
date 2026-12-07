import { i18n } from "@/lib/i18n";
import { isMac, isWindows } from "@/lib/platform";

/** Platform wording for the "show this path in the OS file browser" row. */
export const getRevealLabel = (): string =>
  isMac
    ? i18n.t("navigation:menus.common.showInFinder")
    : isWindows
      ? i18n.t("navigation:menus.common.showInExplorer")
      : i18n.t("navigation:menus.common.showInFileManager");
