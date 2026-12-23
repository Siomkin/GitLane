// Public types and helpers re-exported through `src/store/ui.ts` so callers
// keep one import site while every concern lives in its own slice under `ui/`.

export type { AccentColor } from "@/lib/accent";
export {
  DEFAULT_COMMIT_AVATAR_STYLE,
  sanitizeAvatarSeed,
  sanitizeChangesView,
  sanitizeCollapsedStagingSections,
  sanitizeCommitAvatarStyle,
  sanitizeFileListSort,
  sanitizeFileListView,
  sanitizeIdentityAvatarSeeds,
  sanitizeStagingGroupBy,
  sanitizeStagingOrder,
  sanitizeTrackedOrder,
  type CommitAvatarStyle,
  type Density,
  type LanguagePreference,
  type StagingSectionKey,
  type SupportedLocale,
  type Theme,
} from "./appearance";
export type { HistFilter } from "./historySearch";
export { overlayOpenDialogs } from "./dialogs";
export { friendlyRepoError } from "./toasts";
export {
  NavViewMode,
  sanitizeCollapsedNavSections,
  sanitizeNavViewMode,
  type NavSectionKey,
} from "./navigator";
export { GRAPH_COL_WIDTH_LIMITS, RIGHT_RAIL_WIDTH, sanitizeRightPanelCollapsed } from "./panels";
export {
  AUTO_FETCH_MINUTES,
  DEFAULT_AUTO_FETCH_MINUTES,
  sanitizeAutoFetchMinutes,
  type AutoFetchMinutes,
} from "./updatePrefs";
export {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  DEFAULT_GRAPH_DATE_SHOW_TIME,
  GRAPH_COLUMN_ORDER,
  GRAPH_COLUMN_WIDTH_LIMITS,
  GraphColumnId,
  canToggleGraphColumn,
  isDefaultGraphColumnPrefs,
  isDefaultGraphColumnWidths,
  isDefaultGraphColumns,
  sanitizeGraphColumnWidths,
  sanitizeGraphColumns,
  sanitizeGraphDateShowTime,
  sanitizeGraphDateWidthCustomized,
  visibleGraphColumnCount,
  type GraphColumnVisibility,
  type GraphColumnWidths,
  type ResizableGraphColumnId,
} from "./graphColumns";
export {
  FileMenuKind,
  MenuKind,
  actionMenuOf,
  commitMenuOf,
  contextMenuOf,
  fileMenuOf,
  graphColumnsMenuOf,
  remoteMenuOf,
  repoGroupMenuOf,
  repoTabMenuOf,
  stashMenuOf,
  tagMenuOf,
  wipMenuOf,
  worktreeMenuOf,
  type ActionMenu,
  type CommitMenu,
  type ContextMenu,
  type FileMenu,
  type GraphColumnsMenu,
  type OpenMenu,
  type RemoteMenu,
  type RepoGroupMenu,
  type RepoTabMenu,
  type StashMenu,
  type TagMenu,
  type WipMenu,
  type WorktreeMenu,
} from "./menus";
export type {
  AiActionsRequest,
  ConfirmRequest,
  DeleteBranchRequest,
  DeleteWorktreeRequest,
  EditCommitMessageRequest,
  GithubSigninRequest,
  HandoffRequest,
  PromptOption,
  PromptRequest,
  ProviderOauthSigninRequest,
  RemoveDetachedRequest,
  SquashRequest,
  WorktreeConflictDialogRequest,
} from "./dialogs";
export type { AgentCommitDraftRequest } from "./composer";
export type { StackedReviewRoute } from "./viewRouting";
export type { ReviewNote } from "./reviewNotes";
export type {
  AccountsConnectIntent,
  AccountsConnectPrefill,
  AccountsConnectReason,
  IdentitiesIntent,
  ProfilePrefill,
  SettingsReturn,
  SettingsTab,
} from "./settings";
export type { ShortcutsSlice } from "./shortcuts";
export { overlayOpenWindows } from "./windows";
export type { RepoSettingsRemotesIntent, RepoSettingsSection } from "./windows";
export type { TerminalView } from "./terminalChrome";
/** Re-exported so the draft action's signature has one import site. */
export type { AcpAgent } from "@/lib/api";
// Re-exported so existing `store/ui` importers keep one import site; the union
// itself is defined in lib/prs.ts (single source of truth).
export type { PrFilter } from "@/lib/prs";
