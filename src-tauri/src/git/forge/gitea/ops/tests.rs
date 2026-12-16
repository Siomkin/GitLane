use super::*;
use crate::git::forge::gitea::transport::RestClient;
use crate::git::oauth::http::testing::MockTransport;
use crate::git::types::{Mergeable, PrState, ReviewState};

fn sample_pr_json(number: u64, state: &str, merged: bool) -> String {
    json!({
        "number": number,
        "title": "Preserve custom port",
        "body": "Keeps :3000 on links.",
        "state": state,
        "merged": merged,
        "draft": false,
        "mergeable": true,
        "html_url": format!("https://git.example.com:3000/alice/acme/pulls/{number}"),
        "created_at": "2026-12-16T09:00:00Z",
        "comments": 1,
        "user": { "login": "alice", "full_name": "Alice Example" },
        "head": { "ref": "feat/ports" },
        "base": { "ref": "main" }
    })
    .to_string()
}

#[test]
fn lists_and_maps_open_and_merged_pull_requests() {
    let body = format!(
        "[{},{}]",
        sample_pr_json(42, "open", false),
        sample_pr_json(41, "closed", true)
    );
    let http = MockTransport::new(vec![MockTransport::ok(200, &body)]);
    let api = RestClient::new(
        &http,
        "Gitea",
        "https://git.example.com:3000",
        "git.example.com:3000",
        "tok",
    );

    let prs = list_prs(&api, &repo_path("alice", "acme")).unwrap();
    assert_eq!(prs.len(), 2);
    assert_eq!(prs[0].number, 42);
    assert_eq!(prs[0].state, PrState::Open);
    assert_eq!(prs[0].mergeable, Mergeable::Yes);
    assert_eq!(
        prs[0].url,
        "https://git.example.com:3000/alice/acme/pulls/42"
    );
    assert_eq!(prs[1].state, PrState::Merged);
    assert_eq!(prs[1].mergeable, Mergeable::Unset);
}

#[test]
fn detail_loads_flat_comments_reviews_diff_and_commits() {
    let diff = "diff --git a/src/a.rs b/src/a.rs\n--- a/src/a.rs\n+++ b/src/a.rs\n@@ -1 +1,2 @@\n fn a() {}\n+fn b() {}\n";
    let comments = r#"[{"user":{"login":"bob","full_name":"Bob"},"body":"Looks good","created_at":"2026-12-16T09:10:00Z"}]"#;
    let reviews = r#"[{"user":{"login":"bob","full_name":"Bob"},"state":"APPROVED"}]"#;
    let commits = r#"[{"sha":"abc123","commit":{"message":"Fix port\n\ndetails","author":{"name":"Alice","date":"2026-12-16T08:00:00Z"},"verification":{"verified":true}},"author":{"login":"alice"}}]"#;

    let http = MockTransport::new(vec![
        MockTransport::ok(200, &sample_pr_json(42, "open", false)),
        MockTransport::ok(200, diff),
        MockTransport::ok(200, comments),
        MockTransport::ok_with_headers(200, reviews, &[("X-Total-Count", "1")]),
        MockTransport::ok_with_headers(200, commits, &[("X-Total-Count", "1")]),
    ]);
    let api = RestClient::new(
        &http,
        "Gitea",
        "http://git.lan:3000/git",
        "git.lan:3000",
        "tok",
    );

    let detail = pr_detail(&api, &repo_path("alice", "acme"), 42).unwrap();
    assert_eq!(detail.files, vec!["src/a.rs"]);
    assert_eq!(detail.additions, 1);
    assert_eq!(detail.comment_list.len(), 1);
    assert_eq!(detail.comment_list[0].body, "Looks good");
    assert_eq!(detail.reviews.len(), 1);
    assert_eq!(detail.reviews[0].state, ReviewState::Approved);
    assert_eq!(detail.commits.len(), 1);
    assert_eq!(detail.commits[0].headline, "Fix port");
    assert!(detail.commits[0].verified);
    assert_eq!(http.request_count(), 5);
}

#[test]
fn create_merge_approve_and_close_send_expected_payloads() {
    let http = MockTransport::new(vec![
        MockTransport::ok(201, &sample_pr_json(50, "open", false)),
        MockTransport::ok(200, r#"{"id":1}"#),
        MockTransport::ok(200, ""),
        MockTransport::ok(200, &sample_pr_json(50, "closed", false)),
    ]);
    let api = RestClient::new(
        &http,
        "Forgejo",
        "https://code.example.com:8443",
        "code.example.com:8443",
        "tok",
    );
    let repo = repo_path("alice", "acme");

    let url = create_pr(
        &api,
        &repo,
        "main",
        "feat/x",
        "Add x",
        "desc",
        DraftState::Draft,
    )
    .unwrap();
    assert_eq!(url, "https://git.example.com:3000/alice/acme/pulls/50");
    approve_pr(&api, &repo, 50).unwrap();
    merge_pr(
        &api,
        &repo,
        50,
        MergeMethod::Squash,
        BranchAfterMerge::Delete,
    )
    .unwrap();
    set_pr_state(&api, &repo, 50, PrStateAction::Close).unwrap();

    let reqs = http.requests.lock().unwrap();
    assert_eq!(reqs.len(), 4);
    assert!(reqs[0].body.as_deref().unwrap().contains("WIP: Add x"));
    assert!(reqs[1].body.as_deref().unwrap().contains("APPROVED"));
    assert!(
        reqs[2]
            .body
            .as_deref()
            .unwrap()
            .contains(r#""Do":"squash""#)
    );
    assert!(
        reqs[2]
            .body
            .as_deref()
            .unwrap()
            .contains(r#""delete_branch_after_merge":true"#)
    );
    assert_eq!(reqs[3].method, "PATCH");
    assert!(
        reqs[3]
            .body
            .as_deref()
            .unwrap()
            .contains(r#""state":"closed""#)
    );
}

#[test]
fn handles_dismissed_reviews_request_review_null_created_at_and_create_validation() {
    let pr_null_date = json!({
        "number": 9,
        "title": "wip: draft title",
        "body": null,
        "state": "open",
        "merged": false,
        "draft": false,
        "mergeable": true,
        "html_url": "",
        "created_at": null,
        "comments": 0,
        "user": { "login": "alice" },
        "head": { "ref": "feat/a" },
        "base": { "ref": "main" }
    })
    .to_string();
    let reviews = r#"[
        {"user":{"login":"bob"},"state":"APPROVED","dismissed":true},
        {"user":{"login":"carol"},"state":"REQUEST_REVIEW","dismissed":false},
        {"user":{"login":"dave"},"state":"APPROVED","dismissed":false}
    ]"#;
    let http = MockTransport::new(vec![
        MockTransport::ok(200, &pr_null_date),
        MockTransport::ok(200, ""),
        MockTransport::ok(200, "[]"),
        MockTransport::ok(200, reviews),
        MockTransport::ok(200, "[]"),
        MockTransport::ok(200, "[]"),
        MockTransport::ok(201, &pr_null_date),
    ]);
    let api = RestClient::new(
        &http,
        "Gitea",
        "https://git.example.com:3000",
        "git.example.com:3000",
        "tok",
    );
    let repo = repo_path("alice", "acme");

    let detail = pr_detail(&api, &repo, 9).unwrap();
    assert!(detail.is_draft, "lowercase wip: prefix must detect draft");
    assert_eq!(detail.created_at, "");
    assert_eq!(detail.reviews.len(), 2, "REQUEST_REVIEW must be excluded");
    assert_eq!(detail.reviews[0].state, ReviewState::Dismissed);
    assert_eq!(detail.reviews[1].state, ReviewState::Approved);

    // Blank title rejected before hitting transport.
    assert!(create_pr(&api, &repo, "main", "feat/a", "   ", "", DraftState::Draft).is_err());

    // Lowercase wip: is not double-prefixed, and empty html_url falls back cleanly.
    let created = create_pr(
        &api,
        &repo,
        "main",
        "feat/a",
        "wip: draft title",
        "",
        DraftState::Draft,
    )
    .unwrap();
    assert_eq!(created, "Opened pull request #9");
    let reqs = http.requests.lock().unwrap();
    assert!(
        reqs.last()
            .unwrap()
            .body
            .as_deref()
            .unwrap()
            .contains(r#""title":"wip: draft title""#)
    );
}

#[test]
fn pr_detail_follows_link_headers_across_short_and_empty_filtered_review_pages() {
    // Gitea paginates DB rows before filtering pending reviews: page 2 can be
    // short and page 3 can be completely empty while page 4 still carries a
    // newer verdict change (APPROVED -> REQUEST_CHANGES) advertised via Link.
    let page1 = r#"[
        {"user":{"login":"bob","full_name":"Bob"},"state":"APPROVED","dismissed":false},
        {"user":{"login":"carol","full_name":"Carol"},"state":"COMMENT","dismissed":false}
    ]"#;
    let page2_short = r#"[
        {"user":{"login":"dave","full_name":"Dave"},"state":"COMMENT","dismissed":false}
    ]"#;
    let page3_all_pending_filtered = "[]";
    let page4_verdict_change = r#"[
        {"user":{"login":"bob","full_name":"Bob"},"state":"REQUEST_CHANGES","dismissed":false}
    ]"#;
    let base = "https://git.example.com:3000/api/v1/repos/alice/acme/pulls/42/reviews";
    let http = MockTransport::new(vec![
        MockTransport::ok(200, &sample_pr_json(42, "open", false)),
        MockTransport::ok(200, ""),
        MockTransport::ok(200, "[]"),
        MockTransport::ok_with_headers(
            200,
            page1,
            &[(
                "Link",
                &format!(
                    r#"<{base}?page=2&limit=50>; rel="next", <{base}?page=4&limit=50>; rel="last""#
                ),
            )],
        ),
        MockTransport::ok_with_headers(
            200,
            page2_short,
            &[(
                "Link",
                &format!(
                    r#"<{base}?page=1&limit=50>; rel="prev", <{base}?page=3&limit=50>; rel="next""#
                ),
            )],
        ),
        MockTransport::ok_with_headers(
            200,
            page3_all_pending_filtered,
            &[(
                "Link",
                &format!(
                    r#"<{base}?page=2&limit=50>; rel="prev", <{base}?page=4&limit=50>; rel="next""#
                ),
            )],
        ),
        MockTransport::ok_with_headers(
            200,
            page4_verdict_change,
            &[(
                "Link",
                &format!(
                    r#"<{base}?page=3&limit=50>; rel="prev", <{base}?page=1&limit=50>; rel="first""#
                ),
            )],
        ),
        MockTransport::ok_with_headers(200, "[]", &[("X-Total-Count", "0")]),
    ]);
    let api = RestClient::new(
        &http,
        "Gitea",
        "https://git.example.com:3000",
        "git.example.com:3000",
        "tok",
    );

    let detail = pr_detail(&api, &repo_path("alice", "acme"), 42).unwrap();
    assert_eq!(detail.reviews.len(), 4);
    assert_eq!(detail.reviews[0].author.login, "bob");
    assert_eq!(detail.reviews[0].state, ReviewState::Approved);
    assert_eq!(detail.reviews[2].author.login, "dave");
    assert_eq!(detail.reviews[3].author.login, "bob");
    assert_eq!(detail.reviews[3].state, ReviewState::ChangesRequested);
}

#[test]
fn pr_detail_paginates_reviews_with_total_count_only_across_empty_intermediate_page() {
    // Gitea's /pulls/{index}/reviews sets X-Total-Count without Link and filters
    // pending reviews after DB pagination: with 120 DB rows (limit=50), page 1
    // is short, page 2 is empty [] (all 50 rows pending), and page 3 carries a
    // newer REQUEST_CHANGES verdict from bob.
    let page1 = r#"[
        {"user":{"login":"bob","full_name":"Bob"},"state":"APPROVED","dismissed":false}
    ]"#;
    let page2_all_pending_filtered = "[]";
    let page3_verdict_change = r#"[
        {"user":{"login":"bob","full_name":"Bob"},"state":"REQUEST_CHANGES","dismissed":false}
    ]"#;
    let total = &[("X-Total-Count", "120")];
    let http = MockTransport::new(vec![
        MockTransport::ok(200, &sample_pr_json(42, "open", false)),
        MockTransport::ok(200, ""),
        MockTransport::ok(200, "[]"),
        MockTransport::ok_with_headers(200, page1, total),
        MockTransport::ok_with_headers(200, page2_all_pending_filtered, total),
        MockTransport::ok_with_headers(200, page3_verdict_change, total),
        MockTransport::ok_with_headers(200, "[]", total),
        MockTransport::ok_with_headers(200, "[]", total),
        MockTransport::ok_with_headers(200, "[]", &[("X-Total-Count", "0")]),
    ]);
    let api = RestClient::new(
        &http,
        "Gitea",
        "https://git.example.com:3000",
        "git.example.com:3000",
        "tok",
    );

    let detail = pr_detail(&api, &repo_path("alice", "acme"), 42).unwrap();
    assert_eq!(detail.reviews.len(), 2);
    assert_eq!(detail.reviews[0].author.login, "bob");
    assert_eq!(detail.reviews[0].state, ReviewState::Approved);
    assert_eq!(detail.reviews[1].author.login, "bob");
    assert_eq!(detail.reviews[1].state, ReviewState::ChangesRequested);
}
