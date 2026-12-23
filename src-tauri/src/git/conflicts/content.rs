//! Worktree content reads for conflicted text files.

use crate::num::u64_from_usize;
use git2::{IndexEntry, Repository};
use std::io::Read;
use std::path::Path;

use super::files::is_special_mode;
use crate::git::read::open;
use crate::git::types::ConflictFileContent;
use crate::git::worktree_fs::{MAX_WORKTREE_TEXT_BYTES, open_worktree_file};

/// Which index state [`conflict_file`] requires the file to be in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConflictStage {
    /// The path is still unmerged (has conflict stages).
    Unmerged,
    /// The user has already staged the path's resolution.
    Resolved,
}

impl ConflictStage {
    /// The stage the optional IPC `resolved` flag names; absent means unmerged.
    pub fn from_resolved(resolved: Option<bool>) -> Self {
        if resolved.unwrap_or(false) {
            Self::Resolved
        } else {
            Self::Unmerged
        }
    }
}

/// What a conflicted file's bytes can be used for in the line editor.
enum Decoded {
    Text(String),
    Binary,
    TooLarge,
}

/// NUL-containing or non-UTF-8 bytes are binary. Lossy-decoding invalid UTF-8
/// would replace bytes with U+FFFD and silently corrupt the file when the
/// resolved text is written back.
fn decode(bytes: Vec<u8>) -> Decoded {
    if bytes.contains(&0) {
        return Decoded::Binary;
    }
    String::from_utf8(bytes).map_or(Decoded::Binary, Decoded::Text)
}

/// One conflict stage's blob. The mode comes first (a gitlink has no blob in
/// this repository) and the size from the object header, so an oversized blob is
/// refused without being loaded.
fn read_stage(repo: &Repository, entry: &IndexEntry) -> Result<Decoded, git2::Error> {
    if is_special_mode(entry) {
        return Ok(Decoded::Binary);
    }
    let (size, _) = repo.odb()?.read_header(entry.id)?;
    if size > MAX_WORKTREE_TEXT_BYTES {
        return Ok(Decoded::TooLarge);
    }
    Ok(decode(repo.find_blob(entry.id)?.content().to_vec()))
}

/// The worktree copy of a conflicted text file, including git's merge markers,
/// for the in-app editor to parse. Binary files come back with empty content and
/// `binary: true` (the UI offers a whole-file choice instead of a line editor);
/// files past [`MAX_WORKTREE_TEXT_BYTES`] come back the same way plus
/// `too_large: true`, so the UI can say why.
///
/// [`ConflictStage::Resolved`] reads a conflicted file the user has already
/// staged (its resolution as it now sits in the worktree) under the same cap,
/// so a file keeps its card when it is staged.
///
/// An unmerged read also carries the index stages (`base` / `ours` / `theirs`).
/// An unusable ours or theirs routes the file to the whole-file picker; an
/// unusable base only comes back as `None`, like an add/add conflict.
pub fn conflict_file(
    path: &str,
    file: &str,
    stage: ConflictStage,
) -> Result<ConflictFileContent, git2::Error> {
    let resolved = stage == ConflictStage::Resolved;
    let repo = open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| git2::Error::from_str("bare repository has no worktree"))?;
    // Only a genuine unmerged path (or, once resolved, a staged one) may be read
    // here — not any safe relative file.
    let index = repo.index()?;
    let conflict = if resolved {
        None
    } else {
        index.conflicts()?.flatten().find(|c| {
            c.our
                .as_ref()
                .or(c.their.as_ref())
                .or(c.ancestor.as_ref())
                .is_some_and(|entry| &*String::from_utf8_lossy(&entry.path) == file)
        })
    };
    let readable = if resolved {
        index.get_path(Path::new(file), 0).is_some()
    } else {
        conflict.is_some()
    };
    if !readable {
        let what = if resolved { "staged" } else { "conflicted" };
        return Err(git2::Error::from_str(&format!(
            "{file:?} is not a {what} path"
        )));
    }
    let whole_file = |binary: bool, too_large: bool| ConflictFileContent {
        path: file.to_string(),
        content: String::new(),
        binary,
        too_large,
        base: None,
        ours: None,
        theirs: None,
    };
    // Never follow a symlink (or read a non-regular entry like a submodule
    // directory): a conflicted symlink's worktree entry can point outside the
    // repo (e.g. `link -> /etc/passwd`), and `fs::read` would follow it past the
    // traversal guard above. Report it as binary — the whole-file picker, which
    // never round-trips the worktree bytes — instead of reading the target.
    let Some(mut opened) = open_worktree_file(workdir, file)
        .map_err(|e| git2::Error::from_str(&format!("open {file}: {e}")))?
    else {
        return Ok(whole_file(true, false));
    };
    let mut bytes = Vec::with_capacity(usize::try_from(opened.len().min(1024 * 1024)).unwrap_or(0));
    opened
        .reader()
        .take(u64_from_usize(MAX_WORKTREE_TEXT_BYTES).saturating_add(1))
        .read_to_end(&mut bytes)
        .map_err(|e| git2::Error::from_str(&format!("read {file}: {e}")))?;
    // Past the cap the text can't be edited whole, and a cut copy written back
    // would lose the tail — route it to the whole-file picker like a binary,
    // flagged too large so the UI can say why.
    if bytes.len() > MAX_WORKTREE_TEXT_BYTES {
        return Ok(whole_file(true, true));
    }
    let content = match decode(bytes) {
        Decoded::Text(content) => content,
        Decoded::Binary | Decoded::TooLarge => return Ok(whole_file(true, false)),
    };
    let (mut base, mut ours, mut theirs) = (None, None, None);
    if let Some(conflict) = &conflict {
        for (entry, side) in [(&conflict.our, &mut ours), (&conflict.their, &mut theirs)] {
            let Some(entry) = entry else { continue };
            match read_stage(&repo, entry)? {
                Decoded::Text(text) => *side = Some(text),
                Decoded::Binary => return Ok(whole_file(true, false)),
                Decoded::TooLarge => return Ok(whole_file(true, true)),
            }
        }
        // The base is only a reference: a missing object (partial clone) or an
        // unusable blob must not block merging two valid texts.
        if let Some(entry) = &conflict.ancestor
            && let Ok(Decoded::Text(text)) = read_stage(&repo, entry)
        {
            base = Some(text);
        }
    }
    Ok(ConflictFileContent {
        path: file.to_string(),
        content,
        binary: false,
        too_large: false,
        base,
        ours,
        theirs,
    })
}
