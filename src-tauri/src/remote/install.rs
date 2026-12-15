//! Put the matching agent on a host before connecting (remote-ssh-repos D7):
//! check what is there with one `ssh` exec, fetch this version's signed agent
//! for the host's platform (or reuse the verified cache), upload it over `ssh`,
//! and prune old versions. The server needs only `sh`, `git` and sshd.

use crate::num::u64_from_usize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;

mod fetch;
mod scripts;

use fetch::verified_unpack;
#[cfg(test)]
use fetch::verify;
pub use fetch::{download, release_public_key};
#[cfg(all(test, unix))]
use scripts::SCRIPT_ERROR;
use scripts::{PROBE_MARK, SCRIPT_RAN, VERSION};
pub use scripts::{install_script, probe_script};
pub(super) use scripts::{launch_body, launch_script, remote_sh, script_error};

use super::connect::ssh_command;
use super::locator::Locator;
use super::ssh_errors::{self, AGENT_INSTALL, UNSUPPORTED_PLATFORM};
use crate::git::types::CommandError;

/// Where releases publish `gitlane-agent-<target>.gz` and its `.sig`.
const RELEASE_DOWNLOADS: &str = "https://github.com/Siomkin/GitLane/releases/download";

/// Progress the UI can show while a host is prepared.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Downloading(u8),
    Uploading(u8),
}

/// Fetch `url`'s bytes, reporting percent done.
pub type Fetch<'a> = &'a dyn Fn(&str, &dyn Fn(u8)) -> Result<Vec<u8>, String>;

/// What one `ssh` exec found on the host.
#[derive(Debug, PartialEq, Eq)]
pub struct Probe {
    /// `uname -sm`, e.g. `Linux x86_64`.
    pub platform: String,
    /// The installed agent's `--version` line for this app version, if any.
    pub installed: Option<String>,
}

impl Probe {
    pub fn is_current(&self) -> bool {
        self.installed.as_deref() == Some(format!("gitlane-agent {VERSION}").as_str())
    }
}

pub fn parse_probe(stdout: &str) -> Probe {
    // Everything after the mark; all of it when a shell somehow ate the mark.
    let answer = stdout
        .split_once(PROBE_MARK)
        .map_or(stdout, |(_, after)| after);
    let mut lines = answer.lines().map(str::trim).filter(|l| !l.is_empty());
    let platform = lines.next().unwrap_or_default().to_string();
    let installed = lines
        .find(|l| l.starts_with("gitlane-agent "))
        .map(str::to_string);
    Probe {
        platform,
        installed,
    }
}

pub fn probe(locator: &Locator) -> Result<Probe, CommandError> {
    let output = ssh_command(locator)
        .arg(probe_script())
        .stdin(Stdio::null())
        .output()
        .map_err(|e| {
            ssh_errors::unavailable(
                ssh_errors::UNREACHABLE,
                format!("Could not start ssh for {}: {e}", locator.display_host()),
            )
        })?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        if let Some(err) = probe_failure(locator.display_host(), &stdout, &stderr) {
            return Err(err);
        }
    }
    Ok(parse_probe(&stdout))
}

/// Map a non-zero probe exit to its error: a `SCRIPT_ERROR` from the probe
/// script itself fails fast (even if a login banner printed to stdout), while
/// an empty stdout with no script error is classified as an SSH failure.
fn probe_failure(host: &str, stdout: &str, stderr: &str) -> Option<CommandError> {
    if let Some(why) = script_error(stderr) {
        return Some(ssh_errors::unavailable(
            AGENT_INSTALL,
            format!(
                "Could not install the GitLane agent on {host}: {}",
                crate::redact::redact_secrets(why)
            ),
        ));
    }
    stdout
        .trim()
        .is_empty()
        .then(|| ssh_errors::classify(host, stderr))
}

/// The agent build for a `uname -sm` platform. Linux and macOS on x86_64 and
/// arm64/aarch64 are supported (`remote/ssh-repos`).
pub fn target_for(platform: &str) -> Result<&'static str, CommandError> {
    let mut words = platform.split_whitespace();
    match (words.next(), words.next(), words.next()) {
        (Some("Linux"), Some("x86_64" | "amd64"), None) => Ok("linux-x86_64"),
        (Some("Linux"), Some("aarch64" | "arm64"), None) => Ok("linux-arm64"),
        (Some("Darwin"), Some("x86_64" | "amd64"), None) => Ok("darwin-x86_64"),
        (Some("Darwin"), Some("aarch64" | "arm64"), None) => Ok("darwin-arm64"),
        _ => {
            let shown = platform.trim();
            Err(ssh_errors::unavailable(
                UNSUPPORTED_PLATFORM,
                format!(
                    "GitLane can open repositories on Linux and macOS (x86_64 and arm64) servers; this one is {}.",
                    if shown.is_empty() { "unknown" } else { shown }
                ),
            ))
        }
    }
}

/// This version's agent for `target`: the `GITLANE_AGENT_PATH` file when given
/// (debug builds), else the cached signed archive verified again, else a signed
/// download that is verified, unpacked and cached under `cache_dir`.
pub fn agent_binary(
    target: &str,
    cache_dir: &Path,
    override_path: Option<PathBuf>,
    public_key: &str,
    fetch: Fetch<'_>,
    progress: &dyn Fn(Step),
) -> Result<Vec<u8>, CommandError> {
    let install_error = |why: String| {
        ssh_errors::unavailable(
            AGENT_INSTALL,
            format!("Could not get the GitLane agent: {why}"),
        )
    };
    if let Some(path) = override_path {
        return std::fs::read(&path).map_err(|e| install_error(format!("{}: {e}", path.display())));
    }
    let dir = cache_dir.join(VERSION);
    let cached_gz = dir.join(format!("gitlane-agent-{target}.gz"));
    let cached_sig = dir.join(format!("gitlane-agent-{target}.gz.sig"));
    // Any cache failure (missing file, bad signature, bad archive) is a miss.
    if let (Ok(packed), Ok(sig)) = (std::fs::read(&cached_gz), std::fs::read(&cached_sig))
        && let Ok(binary) = verified_unpack(&packed, &sig, public_key)
    {
        return Ok(binary);
    }
    let asset = format!("{RELEASE_DOWNLOADS}/v{VERSION}/gitlane-agent-{target}.gz");
    let sig = fetch(&format!("{asset}.sig"), &|_| {}).map_err(install_error)?;
    let packed = fetch(&asset, &|pct| progress(Step::Downloading(pct))).map_err(install_error)?;
    let binary = verified_unpack(&packed, &sig, public_key).map_err(install_error)?;
    // Best effort: a failed cache write only means downloading again next time.
    let keep = |path: &Path, bytes: &[u8]| {
        let partial = path.with_extension("partial");
        std::fs::write(&partial, bytes).and_then(|()| std::fs::rename(&partial, path))
    };
    let _ = std::fs::create_dir_all(&dir)
        .and_then(|()| keep(&cached_gz, &packed))
        .and_then(|()| keep(&cached_sig, &sig));
    Ok(binary)
}

/// Upload `binary` to `locator`'s host as this version's agent.
pub fn upload(
    locator: &Locator,
    binary: &[u8],
    progress: &dyn Fn(Step),
) -> Result<(), CommandError> {
    let host = locator.display_host();
    let failed = |why: String| {
        ssh_errors::unavailable(
            AGENT_INSTALL,
            format!("Could not install the GitLane agent on {host}: {why}"),
        )
    };
    let mut child = ssh_command(locator)
        .arg(remote_sh(&install_script(binary.len())))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| failed(e.to_string()))?;
    if let Some(mut stdin) = child.stdin.take() {
        for (i, chunk) in binary.chunks(256 * 1024).enumerate() {
            if stdin.write_all(chunk).is_err() {
                break; // ssh exited; its stderr says why
            }
            let sent = ((i + 1) * 256 * 1024).min(binary.len());
            // u64 so `sent * 100` cannot overflow a 32-bit usize.
            let percent =
                u8::try_from(u64_from_usize(sent) * 100 / u64_from_usize(binary.len().max(1)))
                    .unwrap_or(100);
            progress(Step::Uploading(percent));
        }
    }
    let output = child
        .wait_with_output()
        .map_err(|e| failed(e.to_string()))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    if output.status.success() && stdout.contains(&format!("gitlane-agent {VERSION}")) {
        return Ok(());
    }
    Err(upload_error(
        host,
        &stdout,
        &String::from_utf8_lossy(&output.stderr),
    ))
}

/// A failed upload's error: what the install script said (its own message, else
/// whatever stopped it), or what ssh said when the script never started.
fn upload_error(host: &str, stdout: &str, stderr: &str) -> CommandError {
    let own = script_error(stderr).map(str::to_string);
    if own.is_none() && !stderr.contains(SCRIPT_RAN) && stdout.trim().is_empty() {
        return ssh_errors::classify(host, stderr);
    }
    let said = own.unwrap_or_else(|| {
        let rest: Vec<&str> = stderr.lines().filter(|l| !l.contains(SCRIPT_RAN)).collect();
        rest.join("\n")
    });
    let why = match said.trim() {
        // The script finished, so the agent it installed is the wrong one.
        "" => format!(
            "the installed agent answered \"{}\", not \"gitlane-agent {VERSION}\"",
            stdout.lines().last().unwrap_or_default().trim()
        ),
        said => crate::redact::redact_secrets(said),
    };
    ssh_errors::unavailable(
        AGENT_INSTALL,
        format!("Could not install the GitLane agent on {host}: {why}"),
    )
}

/// Make sure this version's agent is on `locator`'s host. Returns without
/// uploading when it already is.
pub fn ensure_installed(
    locator: &Locator,
    cache_dir: &Path,
    progress: &dyn Fn(Step),
) -> Result<(), CommandError> {
    let found = probe(locator)?;
    if found.is_current() {
        return Ok(());
    }
    let target = target_for(&found.platform)?;
    // An unsigned local agent is a development aid; release builds never read it.
    let override_path = if cfg!(debug_assertions) {
        std::env::var_os("GITLANE_AGENT_PATH").map(PathBuf::from)
    } else {
        None
    };
    let public_key =
        release_public_key().map_err(|why| ssh_errors::unavailable(AGENT_INSTALL, why))?;
    let binary = agent_binary(
        target,
        cache_dir,
        override_path,
        &public_key,
        &download,
        progress,
    )?;
    upload(locator, &binary, progress)
}

#[cfg(test)]
mod tests;
