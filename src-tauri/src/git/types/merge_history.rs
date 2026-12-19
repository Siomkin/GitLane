//! Reflog-backed local merge history types shared across the IPC boundary.

use serde::{Deserialize, Serialize};

/// Whether a recorded local merge produced a merge commit or fast-forwarded the branch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MergeStepKind {
    MergeCommit,
    FastForward,
}

/// Position of a recorded merge step relative to the current branch's `HEAD`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MergeStepStatus {
    Active,
    Undone,
}

/// Direction of a local merge history step. Closed-set enum validated at the command boundary.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MergeStepDirection {
    Back,
    Forward,
}

/// Why a clean one-click merge step refused to mutate and requires reset confirmation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MergeStepConfirmReason {
    DirtyWorktree,
    UntrackedObstructions,
}

/// One recognized local merge entry from the current branch's reflog.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeHistoryStep {
    pub before_oid: String,
    pub after_oid: String,
    pub before_short: String,
    pub after_short: String,
    pub source: String,
    pub kind: MergeStepKind,
    pub status: MergeStepStatus,
    pub timestamp: i64,
    pub before_available: bool,
    pub after_available: bool,
}

/// Current branch's bounded local merge history and `HEAD`-derived Back/Forward cursor.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeHistory {
    pub branch: Option<String>,
    pub head_oid: Option<String>,
    pub steps: Vec<MergeHistoryStep>,
    pub back_index: Option<usize>,
    pub forward_index: Option<usize>,
    pub forward_blocked_by_gc: bool,
    pub back_requires_confirm: bool,
    pub truncated: bool,
}

/// Request payload for a guarded clean adjacent Back/Forward merge history step.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeHistoryStepRequest {
    pub expected_branch: String,
    pub expected_head_oid: String,
    pub target_oid: String,
    pub direction: MergeStepDirection,
    #[serde(default)]
    pub confirmed_state: Option<String>,
}

/// Result of attempting a clean adjacent Back/Forward merge history step.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum MergeHistoryStepOutcome {
    Applied { output: String },
    NeedsConfirmation { reason: MergeStepConfirmReason },
}
