//! Line counts of partly staged files against HEAD.

use super::support::*;

#[test]
fn a_partly_staged_file_carries_its_counts_against_head() {
    let dir = crate::test_support::pid_temp_dir("gitlane-head-counts-test");
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let repo = Repository::init(&dir).unwrap();
    let path = dir.to_str().unwrap();
    for name in [
        "apart.txt",
        "again.txt",
        "undone.txt",
        "staged.txt",
        "[a].txt",
    ] {
        commit(&repo, &dir, name, "1\n2\n3\n4\n5\n6\n7\n8\n9\n");
    }
    let stage = |name: &str, content: &str| {
        fs::write(dir.join(name), content).unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new(name)).unwrap();
        index.write().unwrap();
    };
    for name in [
        "apart.txt",
        "again.txt",
        "undone.txt",
        "staged.txt",
        "[a].txt",
    ] {
        stage(name, "ONE\n2\n3\n4\n5\n6\n7\n8\n9\n");
    }
    // Another line, the same line again, and back to what HEAD has.
    fs::write(dir.join("apart.txt"), "ONE\n2\n3\n4\n5\n6\n7\n8\nNINE\n").unwrap();
    fs::write(dir.join("[a].txt"), "ONE\n2\n3\n4\n5\n6\n7\n8\nNINE\n").unwrap();
    fs::write(dir.join("again.txt"), "UNO\n2\n3\n4\n5\n6\n7\n8\n9\n").unwrap();
    fs::write(dir.join("undone.txt"), "1\n2\n3\n4\n5\n6\n7\n8\n9\n").unwrap();

    let changes = working_changes(path).unwrap();
    let head = |name: &str| {
        let entry = changes.unstaged.iter().find(|f| f.path == name).unwrap();
        let counts = entry.head_counts.unwrap();
        // The list must agree with the diff the Include view opens.
        let shown = working_file_differences(path, name, DiffLayout::Hunks, DiffWhitespace::None)
            .unwrap()
            .diff;
        assert_eq!((counts.add, counts.del), (shown.add, shown.del), "{name}");
        (counts.add, counts.del)
    };
    assert_eq!(head("apart.txt"), (2, 2));
    assert_eq!(head("[a].txt"), (2, 2));
    assert_eq!(head("again.txt"), (1, 1));
    assert_eq!(head("undone.txt"), (0, 0));
    assert!(changes.staged.iter().all(|f| f.head_counts.is_none()));

    let _ = fs::remove_dir_all(&dir);
}
