use serde::Deserialize;

use crate::git::types::PrCommit;

#[derive(Debug, Deserialize)]
pub(in crate::git::forge::origin) struct OriginCommit {
    #[serde(default)]
    sha: String,
    #[serde(default)]
    commit: Option<OriginCommitBody>,
}

#[derive(Debug, Deserialize)]
struct OriginCommitBody {
    #[serde(default)]
    message: String,
    #[serde(default)]
    author: Option<OriginCommitAuthor>,
}

#[derive(Debug, Deserialize)]
struct OriginCommitAuthor {
    #[serde(default)]
    name: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    date: String,
}

impl OriginCommit {
    pub(in crate::git::forge::origin) fn into_commit(self) -> PrCommit {
        let body = self.commit.unwrap_or(OriginCommitBody {
            message: String::new(),
            author: None,
        });
        let headline = body.message.lines().next().unwrap_or("").to_string();
        let author = body.author.unwrap_or(OriginCommitAuthor {
            name: String::new(),
            email: String::new(),
            date: String::new(),
        });
        PrCommit {
            oid: self.sha,
            headline,
            authored_date: author.date,
            author_name: author.name,
            author_login: author.email,
            verified: false,
        }
    }
}

#[derive(Debug, Deserialize)]
pub(in crate::git::forge::origin) struct OriginCommitList {
    /// Origin's REST commits endpoint is `{ "commits": [...] }`. No default:
    /// a missing field must fail so we don't silently yield [].
    #[serde(alias = "commitList")]
    pub(in crate::git::forge::origin) commits: Vec<OriginCommit>,
    #[serde(default)]
    pub(in crate::git::forge::origin) truncated: bool,
}
