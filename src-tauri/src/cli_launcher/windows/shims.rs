//! Contents of the two launcher files (`gitlane.cmd` and its Git Bash twin) and
//! the checks that compare them with what is on disk.

use std::fs;
use std::path::Path;

use super::super::shim::{
    ShimInspection, inspect_shim, read_shim_header, render_posix_shim, render_windows_shim,
};
use super::WindowsPaths;

impl WindowsPaths {
    pub(super) fn render_shim(&self, path_managed: bool) -> Result<String, String> {
        render_windows_shim(
            &self.target_exe,
            &self.local_app_data,
            self.profile,
            path_managed,
        )
    }

    pub(super) fn render_bash_shim(&self) -> Result<String, String> {
        render_posix_shim(&self.target_exe.replace('\\', "/"), self.profile)
    }

    /// Whether the files on disk are what this version would write, as
    /// `(gitlane.cmd, Git Bash script)`, so an outdated install is offered an
    /// update. Windows may report the executable's path in another case. A script
    /// the user put in place of ours is theirs to keep, so it counts as current.
    pub(super) fn shims_are_current(&self) -> (bool, bool) {
        let matches = |path: &Path, expected: Result<String, String>| {
            expected.is_ok_and(|text| {
                fs::read(path).is_ok_and(|bytes| bytes.eq_ignore_ascii_case(text.as_bytes()))
            })
        };
        (
            matches(
                &self.shim_path,
                self.render_shim(read_existing_path_managed(self)),
            ),
            self.bash_path_is_unmanaged() || matches(&self.bash_path, self.render_bash_shim()),
        )
    }

    /// A file GitLane did not write sits where the Git Bash script goes. Install
    /// and uninstall leave it alone.
    pub(super) fn bash_path_is_unmanaged(&self) -> bool {
        fs::symlink_metadata(&self.bash_path).is_ok_and(|meta| {
            !meta.file_type().is_file()
                || !read_shim_header(&self.bash_path).is_ok_and(|content| {
                    matches!(
                        inspect_shim(&content, self.profile.posix_marker()),
                        ShimInspection::Owned { .. }
                    )
                })
        })
    }
}

pub(super) fn read_existing_path_managed(paths: &WindowsPaths) -> bool {
    let Ok(content) = read_shim_header(&paths.shim_path) else {
        return false;
    };
    matches!(
        inspect_shim(&content, paths.profile.windows_marker()),
        ShimInspection::Owned {
            path_managed: true,
            ..
        }
    )
}
