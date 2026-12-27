//! A range that includes the repository's first commit starts from the empty tree.

use super::super::diff_patch;
use super::support::*;

fn range_from_the_first_commit(format: &str) {
    let dir = crate::test_support::pid_temp_dir(&format!("gitlane-root-range-{format}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let object_format = format!("--object-format={format}");
    git_ok(&dir, &["init", "-q", &object_format]);
    git_ok(&dir, &["config", "user.name", "Bench"]);
    git_ok(&dir, &["config", "user.email", "bench@example.test"]);
    git_ok(&dir, &["config", "commit.gpgsign", "false"]);
    for name in ["root.txt", "tip.txt"] {
        fs::write(dir.join(name), "one\n").unwrap();
        git_ok(&dir, &["add", name]);
        git_ok(&dir, &["commit", "-q", "-m", name]);
    }
    let path = dir.to_str().unwrap();
    let base = match format {
        "sha256" => "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321",
        _ => "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
    };

    let range = compare_refs(path, base, Some("HEAD")).unwrap();
    let names: Vec<&str> = range.files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(names, ["root.txt", "tip.txt"]);
    assert_eq!((range.add, range.del), (2, 0));
    assert_eq!((range.ahead, range.behind), (2, 0));

    // Swapped, the same range reads as deletions.
    let swapped = compare_refs(path, "HEAD", Some(base)).unwrap();
    assert_eq!((swapped.add, swapped.del), (0, 2));
    assert_eq!((swapped.ahead, swapped.behind), (0, 2));

    // The per-file diff, the range review and the AI patch read the same range.
    let file = compare_file_diff(
        path,
        base,
        Some("HEAD"),
        "root.txt",
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .unwrap();
    assert_eq!((file.add, file.del), (1, 0));
    assert_eq!(diff_range(path, base, "HEAD").unwrap().len(), 2);
    let patch = diff_patch(path, Some(base), Some("HEAD"), 100_000)
        .unwrap()
        .unwrap();
    assert!(
        patch.contains("diff --git a/root.txt b/root.txt"),
        "{patch}"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn a_range_can_start_at_the_first_commit() {
    range_from_the_first_commit("sha1");
}

#[test]
fn a_range_can_start_at_the_first_commit_in_a_sha256_repository() {
    range_from_the_first_commit("sha256");
}
