import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CodeIcon } from "@/components/ui/icons";
import { remoteUnavailableLabel, useIsRemoteRepo } from "@/hooks/useIsRemoteRepo";
import { getAvailableEditors, useExternalEditors } from "@/store/externalEditors";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { type MenuItem } from "@/components/chrome/overlays/shared";

/** External editor rows shared by working, committed, and repo-file menus.
 *  Respects `MenuPanel`'s one-level submenu limit: 0 editors → omitted,
 *  1 editor → direct `Open in <Name>` row, 2+ editors → direct `Open in <First>`
 *  plus a one-level `Open in Editor` accordion listing all available editors. */
export function useExternalEditorItems(path: string): MenuItem[] {
  const { t } = useTranslation("navigation");
  const editors = useExternalEditors((s) => s.editors);
  const lastUsedEditorId = useExternalEditors((s) => s.lastUsedEditorId);
  const load = useExternalEditors((s) => s.load);
  const openPathInEditor = useRepo((s) => s.openPathInEditor);
  const close = useUi((s) => s.closeOverlays);
  const localOnly = useIsRemoteRepo() ? remoteUnavailableLabel() : undefined;

  // Refresh availability when a file menu opens (store dedupes in-flight loads).
  useEffect(() => {
    void load();
  }, [load]);

  const available = getAvailableEditors(editors, lastUsedEditorId);
  if (available.length === 0) return [];

  const launch = (editorId: string) => {
    close();
    void openPathInEditor(path, editorId);
  };

  const [first] = available;
  const isLastUsed = !localOnly && first.id === lastUsedEditorId;
  const directItem: MenuItem = {
    label: t("menus.file.openIn", { name: first.name }),
    icon: <CodeIcon className="h-4 w-4" />,
    disabled: !!localOnly,
    disabledReason: localOnly,
    trailing: isLastUsed ? (
      <span
        aria-hidden="true"
        className="ml-auto shrink-0 text-[11px] font-medium text-[var(--accent)]"
      >
        {t("menus.file.lastUsed")}
      </span>
    ) : undefined,
    onClick: () => launch(first.id),
  };

  if (available.length === 1) return [directItem];

  return [
    directItem,
    {
      label: t("menus.file.openInEditor"),
      icon: <CodeIcon className="h-4 w-4" />,
      submenu: available.map((editor) => ({
        label: editor.name,
        disabled: !!localOnly,
        disabledReason: localOnly,
        onClick: () => launch(editor.id),
      })),
    },
  ];
}
