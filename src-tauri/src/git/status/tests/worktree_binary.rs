//! Binary diffs whose new side is the working tree.

use super::support::*;
use crate::git::types::BinaryBlob;
use crate::num::u64_from_usize;

/// The contract `BinaryDiff.tsx` relies on: a worktree side carries a computed
/// hash that is in no object database, so its bytes come from the path.
#[test]
fn binary_worktree_side_is_readable_by_path_not_by_oid() {
    use base64::Engine as _;
    let dir = git_temp("binary-worktree-oid");
    let repo = Repository::init(&dir).unwrap();
    let v1: Vec<u8> = vec![0u8, 1, 2, 3, 0, 255, 10, 0];
    let v2: Vec<u8> = vec![0u8, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 255];
    commit_bytes(&repo, &dir, "img.png", &v1);
    fs::write(dir.join("img.png"), &v2).unwrap();
    let path = dir.to_str().unwrap();
    let decode = |blob: BinaryBlob| {
        base64::engine::general_purpose::STANDARD
            .decode(blob.base64.unwrap())
            .unwrap()
    };

    let unstaged = file_diff(
        path,
        "img.png",
        IndexSide::Unstaged,
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .unwrap();
    let compared = compare_file_diff(
        path,
        "HEAD",
        None,
        "img.png",
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .unwrap();

    for diff in [unstaged, compared] {
        assert!(diff.binary);
        assert_eq!(diff.new_size, Some(u64_from_usize(v2.len())));
        let old = read_binary_blob(path, diff.old_oid.as_deref(), None, None).unwrap();
        assert_eq!(decode(old), v1);

        let new_oid = diff.new_oid.expect("libgit2 hashes the loaded file");
        assert!(read_binary_blob(path, Some(&new_oid), None, None).is_err());
        let new = read_binary_blob(path, None, Some("img.png"), None).unwrap();
        assert_eq!(decode(new), v2);
    }

    let _ = fs::remove_dir_all(&dir);
}
