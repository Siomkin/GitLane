import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import { isRemoteLocator } from "@/lib/paths";
import { countLines, FILE_VIEW_MAX_LINES } from "@/lib/lineEndings";
import { useUi } from "./ui";
import { ChangeSource, type FileViewState, type RepoGet, type RepoSet } from "./repoTypes";
import { invalidateFileDiffReconciles } from "./repoFileDiff";

export function inlineEditActions(set: RepoSet, get: RepoGet, invalidateView: () => void) {
  return {
    async openInlineDiffEdit(path: string, source: "index" | "head") {
      const { summary, selectedFile, fileView } = get();
      if (!summary || isRemoteLocator(summary.path) || fileView || selectedFile?.path !== path ||
          selectedFile.source === ChangeSource.Commit || (source === "index" && selectedFile.source !== ChangeSource.Unstaged)) return;
      const pending: FileViewState = {
        surface: "diff",
        baselineSource: source,
        path,
        content: null,
        loading: true,
        error: null,
      };
      invalidateView();
      invalidateFileDiffReconciles();
      set({ fileView: pending });
      try {
        const read = source === "index" ? api.indexFileText : api.repoFileHeadText;
        const [content, baseline] = await Promise.all([
          api.repoFileText(summary.path, path),
          read(summary.path, path),
        ]);
        if (get().fileView !== pending) return;
        if (get().summary?.path !== summary.path || get().selectedFile?.path !== path ||
            get().selectedFile?.source !== selectedFile.source) {
          set({ fileView: null });
          return;
        }
        set({ fileView: { ...pending, content, baseline: baseline ?? "", loading: false } });
        if (Math.max(countLines(content.text ?? ""), countLines(baseline ?? "")) <= FILE_VIEW_MAX_LINES) {
          get().beginFileEdit();
        }
        if (!get().fileView?.edit) set({ fileView: { path, content, baseline, loading: false, error: null } });
      } catch {
        if (get().fileView !== pending) return;
        set({ fileView: null });
        useUi.getState().showToast(t("changes:repoFiles.readError"));
      }
    },
    closeInlineDiffEdit() {
      const view = get().fileView;
      if (view?.surface !== "diff") return;
      get().guardDirtyFileView(() => {
        const cur = get().fileView;
        if (cur?.surface !== "diff" || cur.path !== view.path || cur.edit !== view.edit) return;
        get().closeRepoFile();
        void get().refresh({ scope: "worktree", quiet: true });
      });
    },
  };
}
