//! Reads must never write `.git/index`: libgit2 2.0 saves refreshed stat data by
//! default, which also stages an empty intent-to-add file.

use super::support::*;
use crate::git::status::{diff_patch, list_repo_files};
use crate::git::types::ChangeStatus;

#[test]
fn working_tree_reads_leave_the_index_untouched() {
    let dir = std::env::temp_dir().join(format!(
        "gitlane-index-untouched-test-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let repo = Repository::init(&dir).unwrap();
    commit(&repo, &dir, "stale.txt", "same\n");
    fs::write(dir.join("planned.txt"), "").unwrap();
    assert!(
        Command::new("git")
            .args(["add", "--intent-to-add", "planned.txt"])
            .current_dir(&dir)
            .status()
            .unwrap()
            .success()
    );
    // Unchanged content under a new mtime is what makes libgit2 want to refresh
    // the entry.
    fs::File::options()
        .write(true)
        .open(dir.join("stale.txt"))
        .unwrap()
        .set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000_000))
        .unwrap();

    let path = dir.to_str().unwrap();
    let index = dir.join(".git/index");
    let before = fs::read(&index).unwrap();
    let ws = DiffWhitespace::None;
    let check = |read: &str| {
        assert!(
            fs::read(&index).unwrap() == before,
            "{read} wrote the index"
        );
    };

    let changes = working_changes(path).unwrap();
    check("working_changes");
    assert_eq!(changes.unstaged[0].status, ChangeStatus::Added);
    list_repo_files(path).unwrap();
    check("list_repo_files");
    file_diff(
        path,
        "stale.txt",
        IndexSide::Unstaged,
        DiffLimit::Capped,
        ws,
        DiffLayout::Hunks,
    )
    .unwrap();
    check("file_diff");
    working_file_differences(path, "stale.txt", DiffLayout::Hunks, ws).unwrap();
    check("working_file_differences");
    compare_refs(path, "HEAD", None).unwrap();
    check("compare_refs");
    diff_patch(path, Some("HEAD"), None, 1 << 20).unwrap();
    check("diff_patch");

    let _ = fs::remove_dir_all(&dir);
}
