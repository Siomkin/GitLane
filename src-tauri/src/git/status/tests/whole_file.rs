//! Whole-file diff layout (`DiffLayout::WholeFile`) and >20k-line fallback
//! across all single-file diff endpoints.

use super::support::*;

fn numbered_lines(count: usize) -> String {
    (1..=count).map(|n| format!("line {n}\n")).collect()
}

#[test]
fn whole_file_layout_returns_entire_file_as_one_hunk_across_endpoints() {
    let dir = git_init("whole-file-endpoints");
    let repo = Repository::open(&dir).unwrap();
    let base_text = numbered_lines(30);
    let base_oid = commit(&repo, &dir, "sample.txt", &base_text).to_string();

    let head_text = base_text.replace("line 15\n", "LINE FIFTEEN\n");
    let head_oid = commit(&repo, &dir, "sample.txt", &head_text).to_string();

    let wt_text = head_text.replace("line 28\n", "LINE TWENTY-EIGHT\n");
    fs::write(dir.join("sample.txt"), &wt_text).unwrap();

    let path = dir.to_str().unwrap();

    for (label, diff) in [
        (
            "file_diff",
            file_diff(
                path,
                "sample.txt",
                IndexSide::Unstaged,
                DiffLimit::Capped,
                DiffWhitespace::None,
                DiffLayout::WholeFile,
            )
            .unwrap(),
        ),
        (
            "commit_file_diff",
            commit_file_diff(
                path,
                &head_oid,
                "sample.txt",
                DiffLimit::Capped,
                DiffWhitespace::None,
                DiffLayout::WholeFile,
            )
            .unwrap(),
        ),
        (
            "diff_range_file",
            diff_range_file(
                path,
                &base_oid,
                &head_oid,
                "sample.txt",
                DiffLimit::Capped,
                DiffWhitespace::None,
                DiffLayout::WholeFile,
            )
            .unwrap(),
        ),
        (
            "compare_file_diff",
            compare_file_diff(
                path,
                &base_oid,
                Some(&head_oid),
                "sample.txt",
                DiffLimit::Capped,
                DiffWhitespace::None,
                DiffLayout::WholeFile,
            )
            .unwrap(),
        ),
        (
            "selection_diff_file",
            selection_diff_file(
                path,
                std::slice::from_ref(&head_oid),
                "sample.txt",
                DiffLimit::Capped,
                DiffWhitespace::None,
                DiffLayout::WholeFile,
            )
            .unwrap(),
        ),
    ] {
        assert!(diff.whole_file, "{label}: expected whole_file=true");
        assert!(!diff.truncated, "{label}: expected truncated=false");
        assert_eq!(diff.hunks.len(), 1, "{label}: expected a single hunk");
        // 29 unchanged + 1 del + 1 add = 31 lines.
        assert_eq!(diff.hunks[0].lines.len(), 31, "{label}: expected all lines");
        assert_eq!(diff.hunks[0].lines[0].content, "line 1", "{label}");
        assert_eq!(diff.hunks[0].lines[30].content, "line 30", "{label}");
    }

    drop(repo);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn whole_file_layout_falls_back_to_hunks_when_file_exceeds_line_limit() {
    let dir = git_init("whole-file-fallback");
    let repo = Repository::open(&dir).unwrap();
    let total = DIFF_LINE_LIMIT + 100;
    let base_text = numbered_lines(total);
    let base_oid = commit(&repo, &dir, "huge.txt", &base_text).to_string();

    let head_text = base_text.replace("line 50\n", "LINE FIFTY\n");
    let head_oid = commit(&repo, &dir, "huge.txt", &head_text).to_string();

    let wt_text = head_text.replace("line 100\n", "LINE HUNDRED\n");
    fs::write(dir.join("huge.txt"), &wt_text).unwrap();

    let path = dir.to_str().unwrap();

    for (label, diff) in [
        (
            "file_diff",
            file_diff(
                path,
                "huge.txt",
                IndexSide::Unstaged,
                DiffLimit::Capped,
                DiffWhitespace::None,
                DiffLayout::WholeFile,
            )
            .unwrap(),
        ),
        (
            "commit_file_diff",
            commit_file_diff(
                path,
                &head_oid,
                "huge.txt",
                DiffLimit::Capped,
                DiffWhitespace::None,
                DiffLayout::WholeFile,
            )
            .unwrap(),
        ),
        (
            "compare_file_diff",
            compare_file_diff(
                path,
                &base_oid,
                Some(&head_oid),
                "huge.txt",
                DiffLimit::Capped,
                DiffWhitespace::None,
                DiffLayout::WholeFile,
            )
            .unwrap(),
        ),
        (
            "selection_diff_file",
            selection_diff_file(
                path,
                std::slice::from_ref(&head_oid),
                "huge.txt",
                DiffLimit::Capped,
                DiffWhitespace::None,
                DiffLayout::WholeFile,
            )
            .unwrap(),
        ),
    ] {
        assert!(
            !diff.whole_file,
            "{label}: expected fallback whole_file=false"
        );
        assert!(
            !diff.truncated,
            "{label}: 3-line hunk fallback is not truncated"
        );
        assert_eq!(diff.hunks.len(), 1, "{label}: single 3-line context hunk");
        // 3 context before + 1 del + 1 add + 3 context after = 8 lines.
        assert_eq!(diff.hunks[0].lines.len(), 8, "{label}: 3-line hunk size");
    }

    // Even when the caller requests DiffLimit::Full ("Show full diff"), WholeFile
    // must still enforce DIFF_LINE_LIMIT and fall back to 3-line hunks.
    let full_plus_whole = file_diff(
        path,
        "huge.txt",
        IndexSide::Unstaged,
        DiffLimit::Full,
        DiffWhitespace::None,
        DiffLayout::WholeFile,
    )
    .unwrap();
    assert!(
        !full_plus_whole.whole_file,
        "Full + WholeFile must still fall back to hunks past DIFF_LINE_LIMIT"
    );
    assert_eq!(full_plus_whole.hunks.len(), 1);
    assert_eq!(full_plus_whole.hunks[0].lines.len(), 8);

    // A normal hunk diff populates new_line_count so trailing context is available on initial render.
    let small_base = numbered_lines(60);
    commit(&repo, &dir, "small.txt", &small_base);
    fs::write(
        dir.join("small.txt"),
        small_base.replace("line 2\n", "LINE TWO\n"),
    )
    .unwrap();
    let small_hunk = file_diff(
        path,
        "small.txt",
        IndexSide::Unstaged,
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .unwrap();
    assert_eq!(small_hunk.new_line_count, Some(60));

    drop(repo);
    let _ = fs::remove_dir_all(&dir);
}
