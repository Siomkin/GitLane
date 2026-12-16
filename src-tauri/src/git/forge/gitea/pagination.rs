//! Pagination metadata parsing and bounded loops for Gitea / Forgejo REST v1.
//!
//! Commit and review endpoints have different upstream pagination semantics:
//! - `/pulls/{index}/commits` returns unfiltered pages and sets `Link` /
//!   `X-Total-Count`; a short page without `Link` marks the end.
//! - `/pulls/{index}/reviews` sets `X-Total-Count` without `Link` and filters
//!   pending reviews *after* database pagination, so an intermediate page can
//!   be short or empty (`[]`) while later pages still carry newer verdicts.

use serde::de::DeserializeOwned;

use crate::git::oauth::http::HttpResponse;
use crate::num::u64_from_usize;

use super::super::domain::GithubError;
use super::transport::GiteaApi;

pub(super) const PAGE_SIZE: usize = 50;
pub(super) const MAX_COMMIT_PAGES: usize = 20;
pub(super) const MAX_REVIEW_PAGES: usize = 20;
const MAX_EMPTY_PROBES_AFTER_NOMINAL_END: usize = 2;

/// A single paginated response from Gitea / Forgejo REST API v1.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GiteaPage {
    pub body: String,
    /// `Some(true)` when RFC 5988 `Link` headers advertise `rel="next"`,
    /// `Some(false)` when `Link` headers are present without `rel="next"`,
    /// or `None` when no `Link` pagination header was sent.
    pub has_next_page: Option<bool>,
    /// Parsed `X-Total-Count` header when present.
    pub total_count: Option<u64>,
}

pub(super) fn page_from_response(resp: HttpResponse) -> GiteaPage {
    let has_next_page = parse_link_has_next(resp.header_values("link"));
    let total_count = resp
        .header("x-total-count")
        .and_then(|v| v.trim().parse::<u64>().ok());
    GiteaPage {
        body: resp.body,
        has_next_page,
        total_count,
    }
}

/// Paginate an unfiltered endpoint such as `/pulls/{index}/commits`.
pub(super) fn collect_commit_pages<T: DeserializeOwned>(
    api: &dyn GiteaApi,
    operation: &'static str,
    resource: &str,
    what: &str,
) -> Result<(Vec<T>, bool), GithubError> {
    let mut items = Vec::new();
    let mut truncated = false;
    let mut observed_page_size: Option<usize> = None;

    for page in 1..=MAX_COMMIT_PAGES {
        let path = format!("{resource}?page={page}&limit={PAGE_SIZE}");
        let resp = api.get_page(operation, &path)?;
        let batch: Vec<T> = parse_json(&resp.body, what)?;
        let count = batch.len();
        items.extend(batch);

        match resp.has_next_page {
            Some(true) => {
                if page == MAX_COMMIT_PAGES {
                    truncated = true;
                }
            }
            Some(false) => break,
            None => {
                if let Some(total) = resp.total_count
                    && (total == 0 || u64_from_usize(items.len()) >= total)
                {
                    break;
                }
                if count == 0 {
                    break;
                }
                if page == 1 {
                    observed_page_size = Some(count);
                } else if observed_page_size.is_some_and(|cap| count < cap) {
                    break;
                }
                if page == MAX_COMMIT_PAGES {
                    truncated = true;
                }
            }
        }
    }

    Ok((items, truncated))
}

/// Paginate `/pulls/{index}/reviews`, where Gitea sets `X-Total-Count` without
/// `Link` and filters pending reviews after DB pagination.
pub(super) fn collect_review_pages<T: DeserializeOwned>(
    api: &dyn GiteaApi,
    operation: &'static str,
    resource: &str,
    what: &str,
) -> Result<Vec<T>, GithubError> {
    let mut items = Vec::new();
    let mut max_page_count = 0usize;
    let mut consecutive_empty = 0usize;

    for page in 1..=MAX_REVIEW_PAGES {
        let path = format!("{resource}?page={page}&limit={PAGE_SIZE}");
        let resp = api.get_page(operation, &path)?;
        let batch: Vec<T> = parse_json(&resp.body, what)?;
        let count = batch.len();
        items.extend(batch);
        max_page_count = max_page_count.max(count);
        if count == 0 {
            consecutive_empty = consecutive_empty.saturating_add(1);
        } else {
            consecutive_empty = 0;
        }

        match resp.has_next_page {
            Some(true) => {}
            Some(false) => break,
            None => {
                if let Some(total) = resp.total_count {
                    if total == 0 || u64_from_usize(items.len()) >= total {
                        break;
                    }
                    // At requested PAGE_SIZE there are still DB rows beyond this page,
                    // so never stop on a short or empty filtered page.
                    if u64_from_usize(page.saturating_mul(PAGE_SIZE)) < total {
                        continue;
                    }
                    // Past ceil(total / PAGE_SIZE): continue on non-empty pages (covers
                    // servers with lowered MAX_RESPONSE_ITEMS), and allow one empty
                    // filtered probe when an observed page cap still implies remaining rows.
                    if count > 0 {
                        continue;
                    }
                    let cap_implies_more = max_page_count > 0
                        && u64_from_usize(page.saturating_mul(max_page_count)) < total;
                    if cap_implies_more && consecutive_empty < MAX_EMPTY_PROBES_AFTER_NOMINAL_END {
                        continue;
                    }
                    break;
                }
                // No pagination headers at all (e.g. stripped by proxy): keep going
                // across short filtered pages and stop only on an empty page.
                if count == 0 {
                    break;
                }
            }
        }
    }

    Ok(items)
}

pub(super) fn parse_json<T: DeserializeOwned>(raw: &str, what: &str) -> Result<T, GithubError> {
    serde_json::from_str(raw)
        .map_err(|err| GithubError::InvalidResponse(format!("Failed to parse {what}: {err}")))
}

/// Parse RFC 5988 `Link` response headers to determine whether the server
/// advertised a `rel="next"` page. Returns `None` when no valid `Link`
/// entries are present.
fn parse_link_has_next<'a>(values: impl Iterator<Item = &'a str>) -> Option<bool> {
    let mut saw_entry = false;
    for header in values {
        let mut rest = header;
        while let Some(open) = rest.find('<') {
            rest = &rest[open + 1..];
            let Some(close) = rest.find('>') else {
                break;
            };
            rest = &rest[close + 1..];
            let mut in_quotes = false;
            let mut escaped = false;
            let mut split_at = rest.len();
            for (idx, ch) in rest.char_indices() {
                if escaped {
                    escaped = false;
                    continue;
                }
                match ch {
                    '\\' if in_quotes => escaped = true,
                    '"' => in_quotes = !in_quotes,
                    ',' if !in_quotes => {
                        split_at = idx;
                        break;
                    }
                    _ => {}
                }
            }
            let params = &rest[..split_at];
            rest = rest.get(split_at + 1..).unwrap_or("");
            if link_params_have_rel(params, &mut saw_entry) {
                return Some(true);
            }
        }
    }
    saw_entry.then_some(false)
}

fn link_params_have_rel(params: &str, saw_entry: &mut bool) -> bool {
    let mut in_quotes = false;
    let mut escaped = false;
    let mut start = 0;
    let mut segments = Vec::new();
    for (idx, ch) in params.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        match ch {
            '\\' if in_quotes => escaped = true,
            '"' => in_quotes = !in_quotes,
            ';' if !in_quotes => {
                segments.push(&params[start..idx]);
                start = idx + 1;
            }
            _ => {}
        }
    }
    segments.push(&params[start..]);

    for seg in segments {
        let Some((key, val)) = seg.split_once('=') else {
            continue;
        };
        if !key.trim().eq_ignore_ascii_case("rel") {
            continue;
        }
        *saw_entry = true;
        let trimmed = val.trim();
        let unquoted = trimmed
            .strip_prefix('"')
            .and_then(|s| s.strip_suffix('"'))
            .unwrap_or(trimmed);
        if unquoted
            .split_ascii_whitespace()
            .any(|tok| tok.eq_ignore_ascii_case("next"))
        {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::forge::gitea::transport::RestClient;
    use crate::git::oauth::http::testing::MockTransport;

    #[test]
    fn parses_rfc5988_link_and_total_count_headers() {
        let http = MockTransport::new(vec![
            MockTransport::ok_with_headers(
                200,
                "[]",
                &[
                    (
                        "Link",
                        r#"<https://git.example.com/a,b?page=2>; title="a, b; rel=prev"; rel="next", <https://git.example.com/a,b?page=3>; rel="last""#,
                    ),
                    ("X-Total-Count", "60"),
                ],
            ),
            MockTransport::ok_with_headers(
                200,
                "[]",
                &[(
                    "Link",
                    r#"<https://git.example.com/a?page=2>; title="rel=next"; rel="prev", <https://git.example.com/a?page=1>; rel="first""#,
                )],
            ),
            MockTransport::ok_with_headers(200, "[]", &[("X-Total-Count", "0")]),
            MockTransport::ok(200, "[]"),
        ]);
        let client = RestClient::new(
            &http,
            "Gitea",
            "https://git.example.com",
            "git.example.com",
            "tok",
        );

        let p1 = client
            .get_page("reviews", "repos/a/b/pulls/1/reviews")
            .unwrap();
        assert_eq!(p1.has_next_page, Some(true));
        assert_eq!(p1.total_count, Some(60));

        let p2 = client
            .get_page("reviews", "repos/a/b/pulls/1/reviews")
            .unwrap();
        assert_eq!(p2.has_next_page, Some(false));
        assert_eq!(p2.total_count, None);

        let p3 = client
            .get_page("reviews", "repos/a/b/pulls/1/reviews")
            .unwrap();
        assert_eq!(p3.has_next_page, None);
        assert_eq!(p3.total_count, Some(0));

        let p4 = client
            .get_page("reviews", "repos/a/b/pulls/1/reviews")
            .unwrap();
        assert_eq!(p4.has_next_page, None);
        assert_eq!(p4.total_count, None);
    }

    #[test]
    fn review_pagination_stops_promptly_when_empty_follows_partial_single_page() {
        // 3 DB records (2 visible + 1 pending) on a default limit=50 server:
        // page 1 returns 2, page 2 returns [] and stops immediately (2 requests).
        let http = MockTransport::new(vec![
            MockTransport::ok_with_headers(200, "[1,2]", &[("X-Total-Count", "3")]),
            MockTransport::ok_with_headers(200, "[]", &[("X-Total-Count", "3")]),
        ]);
        let client = RestClient::new(
            &http,
            "Gitea",
            "https://git.example.com",
            "git.example.com",
            "tok",
        );
        let items: Vec<u32> =
            collect_review_pages(&client, "reviews", "repos/a/b/pulls/1/reviews", "reviews")
                .unwrap();
        assert_eq!(items, vec![1, 2]);
        assert_eq!(http.request_count(), 2);
    }

    #[test]
    fn commit_pagination_handles_reduced_server_page_size_and_cap_truncation() {
        let make_page = |start: usize, count: usize| {
            let items: Vec<usize> = (start..start + count).collect();
            serde_json::to_string(&items).unwrap()
        };

        // Server enforces MAX_RESPONSE_ITEMS = 20 on a 60-commit PR without Link headers.
        let http = MockTransport::new(vec![
            MockTransport::ok(200, &make_page(0, 20)),
            MockTransport::ok(200, &make_page(20, 20)),
            MockTransport::ok(200, &make_page(40, 20)),
            MockTransport::ok(200, "[]"),
        ]);
        let client = RestClient::new(
            &http,
            "Gitea",
            "https://git.example.com:3000",
            "git.example.com:3000",
            "tok",
        );
        let (items, truncated) = collect_commit_pages::<usize>(
            &client,
            "commits",
            "repos/a/b/pulls/7/commits",
            "commits",
        )
        .unwrap();
        assert_eq!(items.len(), 60);
        assert!(!truncated);

        // Hitting MAX_COMMIT_PAGES marks truncated = true.
        let capped_responses = (0..MAX_COMMIT_PAGES)
            .map(|p| MockTransport::ok(200, &make_page(p * 20, 20)))
            .collect();
        let capped_http = MockTransport::new(capped_responses);
        let capped_client = RestClient::new(
            &capped_http,
            "Gitea",
            "https://git.example.com:3000",
            "git.example.com:3000",
            "tok",
        );
        let (capped, capped_truncated) = collect_commit_pages::<usize>(
            &capped_client,
            "commits",
            "repos/a/b/pulls/7/commits",
            "commits",
        )
        .unwrap();
        assert_eq!(capped.len(), MAX_COMMIT_PAGES * 20);
        assert!(capped_truncated);
    }

    #[test]
    fn review_pagination_handles_total_count_only_under_lowered_server_page_cap() {
        // Server lowers MAX_RESPONSE_ITEMS=5 on an 11-review PR, omits Link,
        // and filters all 5 rows on page 2 as pending reviews.
        let total = &[("X-Total-Count", "11")];
        let http = MockTransport::new(vec![
            MockTransport::ok_with_headers(200, "[1,2,3,4,5]", total),
            MockTransport::ok_with_headers(200, "[]", total),
            MockTransport::ok_with_headers(200, "[99]", total),
            MockTransport::ok_with_headers(200, "[]", total),
        ]);
        let client = RestClient::new(
            &http,
            "Gitea",
            "https://git.example.com:3000",
            "git.example.com:3000",
            "tok",
        );
        let items: Vec<usize> =
            collect_review_pages(&client, "reviews", "repos/a/b/pulls/42/reviews", "reviews")
                .unwrap();
        assert_eq!(items, vec![1, 2, 3, 4, 5, 99]);
        assert_eq!(http.request_count(), 4);
    }
}
