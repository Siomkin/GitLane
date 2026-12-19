// Mirrors `src-tauri/src/git/types/merge_history.rs` — keep field names in sync
// (all camelCase serde).

export const MergeStepKind = {
  MergeCommit: "mergeCommit",
  FastForward: "fastForward",
} as const;
export type MergeStepKind = (typeof MergeStepKind)[keyof typeof MergeStepKind];

export const MergeStepStatus = {
  Active: "active",
  Undone: "undone",
} as const;
export type MergeStepStatus = (typeof MergeStepStatus)[keyof typeof MergeStepStatus];

export const MergeStepDirection = {
  Back: "back",
  Forward: "forward",
} as const;
export type MergeStepDirection = (typeof MergeStepDirection)[keyof typeof MergeStepDirection];

export const MergeStepConfirmReason = {
  DirtyWorktree: "dirtyWorktree",
  UntrackedObstructions: "untrackedObstructions",
} as const;
export type MergeStepConfirmReason =
  (typeof MergeStepConfirmReason)[keyof typeof MergeStepConfirmReason];

export interface MergeHistoryStep {
  beforeOid: string;
  afterOid: string;
  beforeShort: string;
  afterShort: string;
  source: string;
  kind: MergeStepKind;
  status: MergeStepStatus;
  timestamp: number;
  beforeAvailable: boolean;
  afterAvailable: boolean;
}

export interface MergeHistory {
  branch: string | null;
  headOid: string | null;
  steps: MergeHistoryStep[];
  backIndex: number | null;
  forwardIndex: number | null;
  forwardBlockedByGc: boolean;
  backRequiresConfirm: boolean;
  truncated: boolean;
}

export interface MergeHistoryStepRequest {
  expectedBranch: string;
  expectedHeadOid: string;
  targetOid: string;
  direction: MergeStepDirection;
  confirmedState?: string;
}

export type MergeHistoryStepOutcome =
  | { status: "applied"; output: string }
  | { status: "needsConfirmation"; reason: MergeStepConfirmReason };
