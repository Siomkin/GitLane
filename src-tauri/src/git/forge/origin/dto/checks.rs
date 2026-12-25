use serde::Deserialize;

use crate::git::types::{CheckState, PrCheck};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge::origin) struct OriginCheck {
    #[serde(default)]
    name: String,
    #[serde(default)]
    status: String,
    #[serde(default)]
    conclusion: Option<String>,
    #[serde(default)]
    group: Option<OriginCheckGroup>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum OriginCheckGroup {
    Name(String),
    Detail {
        #[serde(default)]
        name: String,
    },
}

impl OriginCheck {
    pub(in crate::git::forge::origin) fn into_check(self) -> PrCheck {
        let group = match self.group {
            Some(OriginCheckGroup::Name(name)) => name,
            Some(OriginCheckGroup::Detail { name }) => name,
            None => String::new(),
        };
        let name = if group.trim().is_empty() {
            self.name
        } else {
            format!("{} / {}", group.trim(), self.name)
        };
        let state = if !self.status.is_empty() && !self.status.eq_ignore_ascii_case("completed") {
            CheckState::Pending
        } else {
            match self.conclusion.as_deref().unwrap_or_default() {
                "success" => CheckState::Pass,
                "failure" | "cancelled" => CheckState::Fail,
                "neutral" | "skipped" => CheckState::Skipped,
                // gh's rule: no conclusion yet is pending; any other conclusion
                // (`timed_out`, `action_required`, a future value) fails rather
                // than spinning forever on a finished check.
                "" => CheckState::Pending,
                _ => CheckState::Fail,
            }
        };
        PrCheck { name, state }
    }
}
