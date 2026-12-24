import { api, toCommandError } from "@/lib/api";
import { t } from "@/lib/i18n";
import { lineEndingOf, toLf, withLineEnding } from "@/lib/lineEndings";
import { useUi } from "@/store/ui";
import { inlineEditActions } from "./inlineEdit";
import type { RepoGet, RepoSet, RepoState } from "./types";
import { requestLease } from "@/store/requestLease";
import {
  discardUnsavedConfirm,
  fileViewHoldsDraft,
  isFileViewEditable,
} from "@/store/fileViewState";

/** Whether a `repo_file_text` failure means the file is gone (absent on the
 * newly checked-out branch, deleted, or replaced by a non-regular entry) versus
 * a transient read error — Rust decides and says so with `fileMissing`. A gone
 * file dismisses the viewer; a transient error leaves the last-good content on
 * screen. */
const isMissingFileError = (e: unknown): boolean => toCommandError(e).code === "fileMissing";

/** The Files browser: the right panel's repository file listing and the
 * read-only file view it opens in the center pane. Both are repo-bound and
 * fetched behind monotonic request-generation guards so an older response can
 * never overwrite a newer one — watcher-driven reloads and rapid re-clicks can
 * complete out of order (repo-path identity alone can't tell them apart, since
 * reopening the same file keeps the same path). */
export function createRepoFilesActions(
  set: RepoSet,
  get: RepoGet,
): Pick<
  RepoState,
  | "openInlineDiffEdit"
  | "closeInlineDiffEdit"
  | "loadRepoFiles"
  | "loadCommitTreeFiles"
  | "openRepoFile"
  | "guardDirtyFileView"
  | "requestOpenRepoFile"
  | "reloadFileView"
  | "closeRepoFile"
  | "beginFileEdit"
  | "updateFileDraft"
  | "revertFileEdit"
  | "endFileEdit"
  | "saveFileEdit"
> {
  // Per-store request leases. Only the newest request may publish; a
  // superseded in-flight response (older claim) is dropped on arrival.
  const listGen = requestLease();
  const commitListGen = requestLease();
  const viewGen = requestLease();
  const reloadGen = requestLease();
  const saveGen = requestLease();
  const baselineGen = requestLease();

  // Fetch the committed (HEAD) baseline for the uncommitted-change gutter/ruler
  // and attach it to the open file — best-effort (a failure just means no
  // markers) and fired after the content read so it never perturbs the content
  // freshness guards. Guarded so a slow response can't attach to a different
  // file. Kept separate (not Promise.all with the content read) so the content
  // read's request sequencing is unchanged.
  const fetchBaseline = (repoPath: string, path: string, source: "index" | "head" = "head") => {
    // Generation guards on both `baselineGen` and `viewGen` so a delayed
    // worktree baseline cannot attach to a newer open of the same path (e.g.
    // switching from the worktree file to its historical commit view, where
    // `fetchBaseline` is skipped).
    const gen = baselineGen.claim();
    const viewToken = viewGen.current();
    const read = source === "index" ? api.indexFileText : api.repoFileHeadText;
    void Promise.resolve(read(repoPath, path))
      .then((baseline) => {
        if (typeof baseline !== "string" && baseline !== null) return; // only a real string / null
        const cur = get().fileView;
        if (
          baselineGen.isCurrent(gen) &&
          viewGen.isCurrent(viewToken) &&
          get().summary?.path === repoPath &&
          cur?.path === path &&
          !cur.oid
        ) {
          set({ fileView: { ...cur, baseline: cur.surface === "diff" ? (baseline ?? "") : baseline } });
        }
      })
      .catch(() => {});
  };

  return {
    ...inlineEditActions(set, get, () => {
      viewGen.claim();
    }),
    loadRepoFiles: async () => {
      const { summary } = get();
      if (!summary) return;
      const repoPath = summary.path;
      const gen = listGen.claim();
      // Keep the previous listing visible while reloading (watcher refreshes
      // would otherwise flash the tree empty on every worktree change).
      set((s) => ({
        repoFiles: {
          files: s.repoFiles?.files ?? [],
          truncated: s.repoFiles?.truncated ?? false,
          loading: true,
          error: null,
        },
      }));
      // Also require the slice to still be present: a repo switch / tab close /
      // missing-repo reset nulls `repoFiles` without bumping `listGen`, so a
      // response that resolves after such a reset (same path, same generation)
      // must not republish — otherwise it sticks, since FilesPanel only reloads
      // when `repoFiles` is null.
      const fresh = () =>
        listGen.isCurrent(gen) && get().summary?.path === repoPath && get().repoFiles !== null;
      try {
        const { paths, truncated } = await api.listRepoFiles(repoPath);
        if (!fresh()) return;
        set({ repoFiles: { files: paths, truncated, loading: false, error: null } });
      } catch (e) {
        if (!fresh()) return;
        set((s) => ({
          repoFiles: {
            files: s.repoFiles?.files ?? [],
            truncated: s.repoFiles?.truncated ?? false,
            loading: false,
            error: String(e),
          },
        }));
      }
    },

    // The commit listing is selection-driven and immutable (a commit's tree
    // never changes): no watcher refresh drives it, only an oid change or a
    // retry. Same lease shape as `loadRepoFiles` — a slow response for a
    // commit the user has since deselected/replaced must not republish. The
    // slice carries its oid and the panel renders only a match, so switching
    // commits drops the old rows the same frame the selection moves.
    loadCommitTreeFiles: async (oid) => {
      const { summary } = get();
      if (!summary) return;
      const repoPath = summary.path;
      const gen = commitListGen.claim();
      set((s) => ({
        commitTreeFiles: {
          oid,
          files: s.commitTreeFiles?.oid === oid ? s.commitTreeFiles.files : [],
          truncated: s.commitTreeFiles?.oid === oid ? s.commitTreeFiles.truncated : false,
          loading: true,
          error: null,
        },
      }));
      const fresh = () =>
        commitListGen.isCurrent(gen) &&
        get().summary?.path === repoPath &&
        get().commitTreeFiles?.oid === oid;
      try {
        const { paths, truncated } = await api.listCommitFiles(repoPath, oid);
        if (!fresh()) return;
        set({ commitTreeFiles: { oid, files: paths, truncated, loading: false, error: null } });
      } catch (e) {
        if (!fresh()) return;
        set({ commitTreeFiles: { oid, files: [], truncated: false, loading: false, error: String(e) } });
      }
    },

    openRepoFile: async (path, edit, oid) => {
      const { summary } = get();
      if (!summary) return;
      const repoPath = summary.path;
      const gen = viewGen.claim();
      // Opening a file is an explicit center-pane route: clear the sibling
      // inspection surfaces that outrank "file" in deriveCenterView (compare,
      // file history, stacked review) so the file actually surfaces instead of
      // silently waiting behind them. (The pulls tab still outranks it — the
      // Files affordances aren't reachable there.)
      set((state) => ({
        fileSelectionRequestId: state.fileSelectionRequestId + 1,
        diffLoading: false,
        compare: null,
        fileHistory: null,
        fileView: { path, oid: oid ?? null, content: null, loading: true, error: null },
      }));
      useUi.getState().closeStackedReview();
      // Require the open file to still be *this* path: `closeRepoFile`,
      // `returnToGraph`, and lifecycle resets clear/replace `fileView` without
      // bumping `viewGen`, so a slow response that resolves after the user
      // closed the file (or opened another) must not resurrect the viewer.
      const fresh = () =>
        viewGen.isCurrent(gen) && get().summary?.path === repoPath && get().fileView?.path === path;
      try {
        // A commit view reads the blob that commit recorded; a worktree read
        // would show today's disk, not history.
        const content = oid
          ? await api.commitFileText(repoPath, oid, path)
          : await api.repoFileText(repoPath, path);
        if (!fresh()) return;
        set({ fileView: { path, oid: oid ?? null, content, loading: false, error: null } });
        // The HEAD baseline drives the uncommitted-change gutter — meaningless
        // for a historical tree, where the content never moves under the user.
        if (!oid) fetchBaseline(repoPath, path);
        // The diff view's Edit button lands straight in the editor; a file the
        // guards refuse (binary, truncated, remote, mixed endings) stays
        // read-only, where the workspace shows the blocked reason.
        if (edit) get().beginFileEdit();
      } catch (e) {
        if (!fresh()) return;
        set({ fileView: { path, oid: oid ?? null, content: null, loading: false, error: String(e) } });
      }
    },

    reloadFileView: async () => {
      const { summary, fileView } = get();
      if (!summary || !fileView) return;
      // A commit view is immutable — the blob never changes, so a watcher tick
      // has nothing to refresh (and no worktree file to re-read).
      if (fileView.oid) return;
      const repoPath = summary.path;
      const path = fileView.path;
      // Never re-read the content under an open edit session — a watcher tick
      // (including the one our own save fires) would otherwise clobber the draft.
      // Refresh the matching baseline (HEAD or index) so highlights stay current.
      if (fileView.edit || fileView.surface === "diff") {
        if (fileView.edit) fetchBaseline(repoPath, path, fileView.baselineSource ?? "head");
        return;
      }
      // Defer to a user-driven open (capture `viewGen`, don't bump — a newer
      // `openRepoFile` bumps it and supersedes this) and to any newer reload
      // (bump `reloadGen`), so the freshest read always wins and a slower older
      // reload can't overwrite it. No loading flip — the current content stays
      // on screen until the fresh read lands.
      const vg = viewGen.current();
      const rg = reloadGen.claim();
      const fresh = () =>
        viewGen.isCurrent(vg) &&
        reloadGen.isCurrent(rg) &&
        get().summary?.path === repoPath &&
        get().fileView?.path === path;
      try {
        const content = await api.repoFileText(repoPath, path);
        if (!fresh()) return;
        set({ fileView: { path, content, loading: false, error: null } });
        // Re-read the baseline too — a checkout/commit moves HEAD.
        fetchBaseline(repoPath, path);
      } catch (e) {
        if (!fresh()) return;
        // Only a genuinely-gone file dismisses the viewer (e.g. it doesn't exist
        // on the newly checked-out branch); a transient read error keeps the
        // last-good content rather than closing it out from under the user.
        if (isMissingFileError(e)) {
          set((state) => ({
            fileSelectionRequestId: state.fileSelectionRequestId + 1,
            diffLoading: false,
            fileView: null,
          }));
        }
      }
    },

    guardDirtyFileView: (run) => {
      const fileView = get().fileView;
      if (!fileViewHoldsDraft(fileView)) return run();
      // Refuse navigation while a save is committing: a discard confirm here would
      // claim the edits were dropped while the (uncancellable) write still lands
      // on disk. The write is near-instant, so a retry normally just works.
      if (fileView?.edit?.saving) {
        useUi.getState().showToast(t("errors:files.stillSaving"));
        return undefined;
      }
      useUi.getState().requestConfirm({
        ...discardUnsavedConfirm(),
        // Re-check at execution time: a ⌘S between opening this dialog and
        // confirming it must not let navigation proceed while the write lands.
        onConfirm: () => {
          if (get().fileView?.edit?.saving) return;
          run();
        },
      });
      return undefined;
    },

    requestOpenRepoFile: (path, oid) => {
      get().guardDirtyFileView(() => void get().openRepoFile(path, undefined, oid));
    },

    closeRepoFile: () =>
      set((state) => ({
        fileSelectionRequestId: state.fileSelectionRequestId + 1,
        diffLoading: false,
        fileView: null,
      })),

    beginFileEdit: () => {
      const { summary, fileView } = get();
      if (!fileView || !isFileViewEditable(fileView, get().summary?.path) || fileView.edit) return;
      // Starting a new edit session invalidates any still-in-flight save from a
      // previous one on the same path (close → reopen → edit), so its late
      // response can't publish into this fresh session.
      saveGen.claim();
      set({
        fileView: {
          ...fileView,
          edit: {
            draft: toLf(fileView.content!.text ?? ""),
            baseSize: fileView.content!.size,
            baseExpectedState: fileView.content!.expectedState!,
            saving: false,
            error: null,
          },
        },
      });
      // Refresh the baseline on edit entry so the change gutter reflects any
      // checkout since the file was opened.
      if (summary?.path && fileView.surface !== "diff") fetchBaseline(summary.path, fileView.path);
    },

    updateFileDraft: (text) => {
      const { fileView } = get();
      if (!fileView?.edit) return;
      // A tab still opening would wipe this draft when it lands, with no one
      // asked: typing here means the user is staying on this repository.
      get().cancelPendingOpen();
      set({ fileView: { ...fileView, edit: { ...fileView.edit, draft: text, error: null } } });
    },

    revertFileEdit: () => {
      const { fileView } = get();
      if (!fileView?.edit) return;
      set({
        fileView: {
          ...fileView,
          edit: { ...fileView.edit, draft: toLf(fileView.content?.text ?? ""), error: null },
        },
      });
    },

    endFileEdit: () => {
      const { fileView } = get();
      if (!fileView?.edit) return;
      set({ fileView: { ...fileView, edit: null } });
    },

    saveFileEdit: async () => {
      const { summary, fileView } = get();
      if (!summary || !fileView?.edit || !fileView.content) return;
      if (fileView.edit.saving) return;
      const repoPath = summary.path;
      const path = fileView.path;
      // The draft is LF (the textarea normalizes); write it back in the file's
      // own style so a CRLF file keeps CR LF on every line.
      const draft = withLineEnding(fileView.edit.draft, lineEndingOf(fileView.content.text ?? ""));
      const baseSize = fileView.edit.baseSize;
      const baseExpectedState = fileView.edit.baseExpectedState;
      // A monotonic guard so a response can't publish into a *different* edit
      // session — closing and reopening the same path mid-save bumps this, and
      // the stale result is dropped. (The textarea is read-only while saving, so
      // the captured `draft` can't go stale under the in-flight write.)
      const gen = saveGen.claim();
      set({ fileView: { ...fileView, edit: { ...fileView.edit, saving: true, error: null } } });
      try {
        const result = await api.writeRepoFile(repoPath, path, draft, baseSize, baseExpectedState);
        // Only publish if the same file is still open in the same save session.
        const cur = get().fileView;
        if (!saveGen.isCurrent(gen) || get().summary?.path !== repoPath || cur?.path !== path || !cur?.edit) return;
        // Republish the saved text as the clean baseline: `content.text` now
        // equals the draft (dirty clears), and both lease fields advance so a
        // second save guards the bytes produced by this one.
        set({
          fileView: {
            ...cur,
            content: cur.content
              ? { ...cur.content, text: draft, size: result.size, expectedState: result.expectedState }
              : cur.content,
            edit: {
              ...cur.edit,
              baseSize: result.size,
              baseExpectedState: result.expectedState,
              saving: false,
              error: null,
            },
          },
        });
        if (cur.surface === "diff") void get().refresh({ scope: "worktree", quiet: true });
      } catch (e) {
        const cur = get().fileView;
        if (!saveGen.isCurrent(gen) || get().summary?.path !== repoPath || cur?.path !== path || !cur?.edit) return;
        set({ fileView: { ...cur, edit: { ...cur.edit, saving: false, error: String(e) } } });
      }
    },
  };
}
