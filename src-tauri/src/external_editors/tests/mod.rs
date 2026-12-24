mod launch;
mod probe;
mod probe_windows;
mod storage;
mod template;

#[cfg(unix)]
use std::fs;

#[cfg(unix)]
pub(super) fn make_executable(path: &std::path::Path, content: &str) {
    use std::os::unix::fs::PermissionsExt;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(path, content).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
}
