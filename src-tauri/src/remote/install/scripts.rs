//! POSIX `sh` scripts run on the remote host during probe, install, and launch.
//!
//! Every script is wrapped in [`remote_sh`] (`sh -c '...'`) so the user's login
//! shell (fish, zsh, bash, sh) never interprets GitLane's script syntax.

pub(super) const VERSION: &str = env!("CARGO_PKG_VERSION");

/// Printed before the probe's answer, so a shell that prints a banner first
/// can't be read as the platform.
pub(super) const PROBE_MARK: &str = "--gitlane-probe--";

/// Starts every error a remote script reports itself, as opposed to ssh's.
pub(super) const SCRIPT_ERROR: &str = "gitlane-install: ";

/// The first thing the install script writes to stderr: with it there, a
/// failure is the script's, whatever its text, and not ssh's.
pub(super) const SCRIPT_RAN: &str = "gitlane-install-started";

/// `own <path>`: owned by the connecting user. Always paired with `[ ! -L ... ]`
/// because `-O` follows symlinks.
const OWN: &str = r#"own() { [ -O "$1" ]; }"#;

/// `no_acl <path>`: on macOS, true when `<path>` carries no ACL entries
/// (`ls -lde` prints ACLs as ` 0: ...`); no-op on non-Darwin hosts.
const NO_ACL: &str = r#"no_acl() { [ "$os" != "Darwin" ] && return 0; _a=$(/bin/ls -lde "$1" 2>/dev/null) || return 1; ! printf '%s\n' "$_a" | /usr/bin/grep -q '^ [0-9]'; }"#;

/// Run `script` through `sh -c` on the host: the user's login shell may be
/// fish or zsh, so everything after it is plain POSIX `sh`.
pub(in crate::remote) fn remote_sh(script: &str) -> String {
    format!("sh -c '{}'", script.replace('\'', r"'\''"))
}

/// Extract the script's own error message if `stderr` contains [`SCRIPT_ERROR`].
pub(in crate::remote) fn script_error(stderr: &str) -> Option<&str> {
    stderr
        .lines()
        .find_map(|line| line.split_once(SCRIPT_ERROR))
        .map(|(_, why)| why.trim())
        .filter(|why| !why.is_empty())
}

/// Fails fast if `$HOME/.gitlane-server` is a symlink or owned by another
/// account, tightens an install made by an earlier version, and runs the agent
/// only when `$HOME/.gitlane-server`, the version directory, and the agent
/// binary are non-symlinks owned by the connecting user with no macOS ACLs.
pub fn probe_script() -> String {
    remote_sh(&format!(
        "{OWN}; {NO_ACL}; os=$(uname -s); \
         base=\"$HOME/.gitlane-server\"; dir=\"$base/{VERSION}\"; agent=\"$dir/gitlane-agent\"; \
         if [ -L \"$base\" ]; then echo \"{SCRIPT_ERROR}$base must not be a symbolic link; remove it on the server\" >&2; exit 4; fi; \
         if [ -e \"$base\" ] && ! own \"$base\"; then echo \"{SCRIPT_ERROR}$base belongs to another account; remove it on the server\" >&2; exit 4; fi; \
         echo {PROBE_MARK}; uname -sm; \
         if [ -d \"$base\" ] && [ ! -L \"$base\" ] && own \"$base\"; then chmod 700 \"$base\" 2>/dev/null || true; fi; \
         if [ ! -L \"$base\" ] && [ ! -L \"$dir\" ] && [ ! -L \"$agent\" ] \
         && own \"$base\" && own \"$dir\" && own \"$agent\" \
         && no_acl \"$base\" && no_acl \"$dir\" && no_acl \"$agent\"; \
         then \"$agent\" --version 2>/dev/null || true; fi"
    ))
}

/// Verify non-symlink, ownership, and macOS ACL invariants on
/// `$HOME/.gitlane-server`, the version directory, and the agent binary, then
/// `exec` the agent in place so `connect()` never launches a swapped or
/// symlink-redirected binary.
pub(in crate::remote) fn launch_body() -> String {
    format!(
        "{OWN}; {NO_ACL}; os=$(uname -s); \
         base=\"$HOME/.gitlane-server\"; dir=\"$base/{VERSION}\"; agent=\"$dir/gitlane-agent\"; \
         if [ -L \"$base\" ]; then echo \"{SCRIPT_ERROR}$base must not be a symbolic link; remove it on the server\" >&2; exit 4; fi; \
         if [ ! -L \"$base\" ] && [ ! -L \"$dir\" ] && [ ! -L \"$agent\" ] \
         && own \"$base\" && own \"$dir\" && own \"$agent\" \
         && no_acl \"$base\" && no_acl \"$dir\" && no_acl \"$agent\"; \
         then exec \"$agent\"; fi; \
         echo \"{SCRIPT_ERROR}$agent failed ownership or ACL verification; reconnect to reinstall\" >&2; exit 4"
    )
}

/// [`launch_body`] wrapped in [`remote_sh`] for direct (unbootstrapped) agent
/// startup over `ssh`.
pub(in crate::remote) fn launch_script() -> String {
    remote_sh(&launch_body())
}

/// The script that installs `size` bytes from stdin as this version's agent,
/// strips inherited macOS ACLs and verifies none remain, checks it runs, and
/// prunes every other version but the newest previous one and any agent still
/// running.
pub fn install_script(size: usize) -> String {
    format!(
        r#"set -e
echo {SCRIPT_RAN} >&2
umask 077
{OWN}
{NO_ACL}
os=$(uname -s)
base="$HOME/.gitlane-server"
dir="$base/{VERSION}"
part="$dir/.gitlane-agent.partial"
if [ -L "$base" ]; then echo "{SCRIPT_ERROR}$base must not be a symbolic link; remove it on the server" >&2; exit 4; fi
for d in "$base" "$dir"; do
  if [ -L "$d" ] && [ "$d" != "$base" ]; then rm -f "$d"; fi
  if [ -e "$d" ] && ! own "$d"; then echo "{SCRIPT_ERROR}$d belongs to another account; remove it on the server" >&2; exit 4; fi
  if [ ! -e "$d" ]; then mkdir "$d"; fi
  chmod 700 "$d"
  if [ "$os" = "Darwin" ]; then /bin/chmod -N "$d" 2>/dev/null || true; fi
  if ! no_acl "$d"; then echo "{SCRIPT_ERROR}$d has an ACL that could not be removed; remove it on the server" >&2; exit 4; fi
done
rm -f "$part"
cat > "$part"
got=$(wc -c < "$part" | tr -d " ")
if [ "$got" != "{size}" ]; then rm -f "$part"; echo "{SCRIPT_ERROR}upload truncated: $got of {size} bytes" >&2; exit 3; fi
chmod 700 "$part"
if [ "$os" = "Darwin" ]; then /bin/chmod -N "$part" 2>/dev/null || true; fi
if ! no_acl "$part"; then rm -f "$part"; echo "{SCRIPT_ERROR}$dir/gitlane-agent has an ACL that could not be removed; remove it on the server" >&2; exit 4; fi
if [ -L "$dir/gitlane-agent" ]; then rm -f "$dir/gitlane-agent"; fi
mv -f "$part" "$dir/gitlane-agent"
"$dir/gitlane-agent" --version
keep=$(ls -1t "$base" | grep -vx "{VERSION}" | head -n 1 || true)
prune=1
running=""
if [ ! -d /proc ]; then
  if uid=$(id -u 2>/dev/null) && running=$(ps -ww -x -u "$uid" -o args= 2>/dev/null); then
    prune=1
  else
    prune=0
  fi
fi
if [ "$prune" = "1" ]; then
  for old in "$base"/*; do
    name=${{old##*/}}
    if [ "$name" = "{VERSION}" ] || [ "$name" = "$keep" ]; then continue; fi
    if [ -d /proc ]; then
      for exe in /proc/[0-9]*/exe; do
        if [ "$(readlink "$exe" 2>/dev/null)" = "$old/gitlane-agent" ]; then continue 2; fi
      done
    elif printf '%s\n' "$running" | grep -Fqx -- "$old/gitlane-agent"; then
      continue
    fi
    rm -rf "$old" || true
  done
fi"#
    )
}
