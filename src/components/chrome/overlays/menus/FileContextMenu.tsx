import { useUi, fileMenuOf, FileMenuKind } from "@/store/ui";
import { CommittedFileMenu } from "./file-context-menu/CommittedFileMenu";
import { DirectoryFileMenu } from "./file-context-menu/DirectoryFileMenu";
import { RepoFileMenu } from "./file-context-menu/RepoFileMenu";
import { WorkingFileMenu } from "./file-context-menu/WorkingFileMenu";

/** Dispatches the open file menu to its variant — Tree-view directory header,
 * working-tree row, committed file, or repository file browser row — by its
 * `kind` discriminant. */
export function FileContextMenu() {
  const menu = useUi(fileMenuOf);
  if (!menu) return null;
  switch (menu.kind) {
    case FileMenuKind.Directory:
      return <DirectoryFileMenu menu={menu} />;
    case FileMenuKind.Working:
      return <WorkingFileMenu menu={menu} />;
    case FileMenuKind.Committed:
      return <CommittedFileMenu menu={menu} />;
    case FileMenuKind.RepoFile:
      return <RepoFileMenu menu={menu} />;
  }
}
