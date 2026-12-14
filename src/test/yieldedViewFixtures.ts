import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";

export interface YieldedViewCase {
  name: string;
  setup: () => void;
}

/** Every non-history center view where a pinned branch sidebar yields. Shared
 * by the toolbar trigger and keyboard-shortcut suites so both stay in lockstep. */
export const YIELDED_NAV_VIEW_CASES: readonly YieldedViewCase[] = [
  {
    name: "pulls",
    setup: () => useUi.setState({ leftTab: "pulls" }),
  },
  {
    name: "conflict",
    setup: () => useRepo.setState({ operation: { kind: "merge", canSkip: false, files: [] } }),
  },
  {
    name: "changes",
    setup: () => useUi.setState({ leftTab: "changes", changesAll: true }),
  },
  {
    name: "review",
    setup: () => useUi.setState({ leftTab: "changes", changesAll: false }),
  },
  {
    name: "stacked",
    setup: () =>
      useUi.setState({ stackedReview: { kind: "commit", oid: "abc1234", title: "Commit" } }),
  },
  {
    name: "review-commit",
    setup: () => useRepo.setState({ selectedFile: { source: "commit", path: "a.ts" } }),
  },
  {
    name: "file",
    setup: () =>
      useRepo.setState({
        fileView: {
          surface: "file",
          path: "a.ts",
          loading: false,
          error: null,
          content: null,
          edit: null,
        },
      }),
  },
  {
    name: "inspect (compare)",
    setup: () =>
      useRepo.setState({
        compare: {
          base: "aaa",
          head: "bbb",
          baseLabel: "main",
          headLabel: "feat",
          scope: "branch",
          title: "main…feat",
          files: [],
          loading: false,
          error: null,
          add: 0,
          del: 0,
          ahead: 0,
          behind: 0,
          pathFilter: "",
          selectedPath: null,
          selectedDiff: null,
          diffLoading: false,
          diffError: null,
        },
      }),
  },
  {
    name: "inspect (fileHistory)",
    setup: () =>
      useRepo.setState({
        fileHistory: {
          path: "a.ts",
          mode: "history",
          entries: [],
          loading: false,
          loadingMore: false,
          error: null,
          hasMore: false,
          nextOffset: 0,
          truncated: false,
          selectedOid: null,
          selectedPath: null,
          selectedDiff: null,
          diffLoading: false,
          diffError: null,
          blame: null,
          blameLoading: false,
          blameError: null,
          blameRevision: null,
          blamePath: null,
          blameSelectedOid: null,
        },
      }),
  },
];
