import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { repoLabel } from "@/lib/paths";
import { tabIdentity } from "@/lib/tabs";
import { CloseIcon, EditIcon, FolderIcon, MinusIcon, PlusIcon } from "@/components/ui/icons";
import { closeRepoGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { repoGroupColorStyles, repoGroupOf, repoNameOf, useUi, repoTabMenuOf } from "@/store/ui";
import { MenuPanel, type MenuItem } from "@/components/chrome/overlays/shared";

/** Right-click menu on a repository tab: what the tab is *called* and which
 * group it belongs to — the two things that tell apart three repositories all
 * checked out into a folder named `frontend`.
 *
 * Both act on the repository *identity* (a worktree tab edits its parent
 * repository), so renaming from any of a repo's tabs renames all of them.
 *
 * Scoped to the repository: what happens to the *group* as a whole (collapse,
 * rename, delete) belongs to `RepoGroupContextMenu`, raised by right-clicking
 * the group itself. Only "Remove from group" lives here, because its subject
 * is this one repository. */
export function RepoTabContextMenu() {
  const { t } = useTranslation("navigation");
  const menu = useUi(repoTabMenuOf);
  const close = useUi((s) => s.closeOverlays);
  const requestPrompt = useUi((s) => s.requestPrompt);
  const repoGroups = useUi((s) => s.repoGroups);
  const repoLabelsByIdentity = useUi((s) => s.repoLabelsByIdentity);
  const setRepoName = useUi((s) => s.setRepoName);
  const createRepoGroup = useUi((s) => s.createRepoGroup);
  const assignRepoGroup = useUi((s) => s.assignRepoGroup);
  const tabInfoByPath = useRepo((s) => s.tabInfoByPath);
  if (!menu) return null;

  const { path } = menu;
  const labels = { repoGroups, repoLabelsByIdentity };
  const identity = tabIdentity(path, tabInfoByPath[path]);
  const customName = repoNameOf(labels, identity);
  const group = repoGroupOf(labels, identity);
  const folderName = repoLabel(identity);

  const rename: MenuItem[] = [{
    label: t("menus.repoTab.rename"),
    icon: <EditIcon className="h-4 w-4" />,
    onClick: () =>
      requestPrompt({
        title: t("menus.repoTab.renameTitle", { name: folderName }),
        message: t("menus.repoTab.renameMessage"),
        placeholder: folderName,
        defaultValue: customName ?? folderName,
        confirmLabel: t("menus.repoTab.renameConfirm"),
        // The prompt only fires on a non-empty value, so clearing a name is a
        // deliberate second action rather than a silently ignored empty submit.
        onSubmit: (name) => setRepoName(identity, name),
      }),
  }];
  if (customName) {
    rename.push({
      label: t("menus.repoTab.useFolderName"),
      icon: <FolderIcon className="h-4 w-4" />,
      onClick: () => {
        close();
        setRepoName(identity, null);
      },
    });
  }

  // Assignment offers every group except the one it is already in, plus a
  // create-and-assign row — so grouping a repo is always one menu away.
  const assign: MenuItem[] = repoGroups
    .filter((g) => g.id !== group?.id)
    .map((g) => ({
      label: g.name,
      icon: (
        <span
          aria-hidden="true"
          className={cn("h-2.5 w-2.5 rounded-full", repoGroupColorStyles[g.color].dot)}
        />
      ),
      onClick: () => {
        close();
        assignRepoGroup(identity, g.id);
      },
    }));
  assign.push({
    label: t("menus.repoTab.newGroup"),
    icon: <PlusIcon className="h-4 w-4" />,
    onClick: () =>
      requestPrompt({
        title: t("menus.repoTab.newGroupTitle"),
        message: t("menus.repoTab.newGroupMessage", { name: customName ?? folderName }),
        placeholder: t("menus.repoTab.newGroupPlaceholder"),
        confirmLabel: t("menus.repoTab.newGroupConfirm"),
        onSubmit: (name) => assignRepoGroup(identity, createRepoGroup(name)),
      }),
  });

  const groupRows: MenuItem[] = [{
    label: group ? t("menus.repoTab.groupAssigned", { name: group.name }) : t("menus.repoTab.assignToGroup"),
    icon: group ? (
      <span
        aria-hidden="true"
        className={cn("h-2.5 w-2.5 rounded-full", repoGroupColorStyles[group.color].dot)}
      />
    ) : (
      <FolderIcon className="h-4 w-4" />
    ),
    submenu: assign,
  }];
  if (group) {
    groupRows.push({
      label: t("menus.repoTab.removeFromGroup"),
      icon: <MinusIcon className="h-4 w-4" />,
      onClick: () => {
        close();
        assignRepoGroup(identity, null);
      },
    });
  }

  const tab: MenuItem[] = [{
    label: t("menus.repoTab.closeTab"),
    icon: <CloseIcon className="h-3 w-3" />,
    onClick: () => {
      close();
      void closeRepoGuarded(path);
    },
  }];

  const heading = (
    <div className="flex w-full min-w-0 flex-col gap-0.5">
      <span className="truncate text-[12px] font-medium text-neutral-800 dark:text-neutral-100">
        {customName ?? folderName}
      </span>
      <span className="truncate font-mono text-[10.5px] text-neutral-400 dark:text-neutral-500">
        {identity}
      </span>
    </div>
  );

  return (
    <MenuPanel
      left={menu.x}
      top={menu.y}
      groups={[rename, groupRows, tab]}
      onClose={close}
      width={230}
      heading={heading}
    />
  );
}
