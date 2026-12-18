//! Running a child under a deadline: the watchdog that kills it, the reap that
//! collects it, and [`output_within`] for one-shot commands built on both.

use crate::num::u64_from_usize;
use std::io::Read;
use std::process::{Child, Command, ExitStatus, Output, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};

/// Default per-stream byte caps for [`run_output_with_timeout`]: 4 MiB stdout
/// (matching `git/forge/bounded_output/limits.rs`) and 1 MiB stderr.
pub(crate) const MAX_TIMED_STDOUT_BYTES: usize = 4 * 1024 * 1024;
pub(crate) const MAX_TIMED_STDERR_BYTES: usize = 1024 * 1024;

/// Error returned by [`run_output_with_timeout`].
#[derive(Debug)]
pub(crate) enum TimedOutputError {
    Launch(std::io::Error),
    Read(std::io::Error),
    StdoutTooLarge(usize),
    TimedOut,
}

fn read_bounded<R: Read>(
    mut reader: R,
    max_bytes: usize,
    drain_overflow: bool,
) -> std::io::Result<(Vec<u8>, bool)> {
    let mut buf = Vec::new();
    let mut chunk = [0_u8; 8192];
    let mut overflowed = false;
    loop {
        match reader.read(&mut chunk) {
            Ok(0) => return Ok((buf, overflowed)),
            Ok(n) => {
                if !overflowed {
                    if buf.len().saturating_add(n) > max_bytes {
                        let room = max_bytes.saturating_sub(buf.len());
                        buf.extend_from_slice(&chunk[..room]);
                        overflowed = true;
                        if !drain_overflow {
                            return Ok((buf, true));
                        }
                    } else {
                        buf.extend_from_slice(&chunk[..n]);
                    }
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => {}
            Err(err) => return Err(err),
        }
    }
}

#[cfg(unix)]
fn isolate_process_group(cmd: &mut Command) {
    let detach_session = || {
        // SAFETY: `setsid` is async-signal-safe (POSIX.1), takes no pointers or
        // Rust state, and runs in a freshly forked child that is not yet a
        // process-group leader. It creates a new session and process group
        // (`pgid == pid`, for `killpg`) while detaching any inherited
        // controlling terminal so interactive shells (`zsh -lic`) or SSH cannot
        // stop on `SIGTTOU`/`SIGTTIN` or open `/dev/tty`.
        if unsafe { libc::setsid() } == -1 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(())
    };
    // SAFETY: `detach_session` invokes only async-signal-safe `libc::setsid`
    // (and `last_os_error` on failure) with no heap allocation or locking.
    unsafe {
        std::os::unix::process::CommandExt::pre_exec(cmd, detach_session);
    }
}

#[cfg(not(unix))]
fn isolate_process_group(_cmd: &mut Command) {}

/// A child that is stopped and collected exactly once: [`reap`] takes it out,
/// so every later reap of the same slot (a Stop, the watchdog, the normal end)
/// finds it empty and signals nothing.
pub(crate) type ChildSlot = Arc<Mutex<Option<Child>>>;

/// Run `cmd` in its own process group under a watchdog and reap, keeping at
/// most `max_stdout` bytes. `None` when it could not start, failed, overflowed,
/// or outlived `timeout` — a hung child must not hold a blocking-pool thread.
pub(crate) fn output_within(
    mut cmd: Command,
    timeout: Duration,
    max_stdout: usize,
) -> Option<Vec<u8>> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    isolate_process_group(&mut cmd);
    let mut child = cmd.spawn().ok()?;
    let stdout = child.stdout.take()?;
    let child: ChildSlot = Arc::new(Mutex::new(Some(child)));
    let finished = Arc::new(AtomicBool::new(false));
    watchdog(Arc::clone(&child), Arc::clone(&finished), timeout);
    let mut bytes = Vec::new();
    let read = stdout
        .take(u64_from_usize(max_stdout).saturating_add(1))
        .read_to_end(&mut bytes);
    let exited = if read.is_err() || bytes.len() > max_stdout {
        false
    } else {
        // stdout closed, so the command is exiting (or the watchdog killed it).
        // Poll instead of blocking in `wait` while holding the lock, so one that
        // closed stdout and then hung is still the watchdog's to kill. An empty
        // slot means the watchdog already reaped it.
        loop {
            match child.lock().ok().map(|mut c| c.as_mut().map(has_exited)) {
                Some(Some(Ok(true))) => break true,
                Some(Some(Ok(false))) => std::thread::sleep(Duration::from_millis(20)),
                _ => break false,
            }
        }
    };
    finished.store(true, Ordering::Relaxed);
    let status = reap(&child);
    status
        .filter(|status| exited && status.success())
        .map(|_| bytes)
}

/// Run `cmd` in its own process group (Unix) or Job Object with
/// `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (Windows) under `timeout`, draining
/// stdout and stderr concurrently with bounded waits and byte caps so neither
/// huge outputs nor `SIGTERM`-ignoring descendants can exhaust memory or block
/// past the deadline.
pub(crate) fn run_output_with_timeout(
    mut cmd: Command,
    timeout: Duration,
    max_stdout: usize,
    max_stderr: usize,
) -> Result<Output, TimedOutputError> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    isolate_process_group(&mut cmd);

    #[cfg(windows)]
    let job = super::timed_windows::WindowsJob::new_kill_on_close();

    let mut child = cmd.spawn().map_err(TimedOutputError::Launch)?;
    #[cfg(windows)]
    if let Some(ref job) = job {
        let _ = job.assign_child(&child);
    }

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let (stdout_tx, stdout_rx) = mpsc::sync_channel(1);
    let (stderr_tx, stderr_rx) = mpsc::sync_channel(1);

    std::thread::spawn(move || {
        let res = match stdout_pipe {
            Some(pipe) => read_bounded(pipe, max_stdout, false),
            None => Ok((Vec::new(), false)),
        };
        let _ = stdout_tx.send(res);
    });
    std::thread::spawn(move || {
        let res = match stderr_pipe {
            Some(pipe) => read_bounded(pipe, max_stderr, true),
            None => Ok((Vec::new(), false)),
        };
        let _ = stderr_tx.send(res);
    });

    let child: ChildSlot = Arc::new(Mutex::new(Some(child)));
    let deadline = Instant::now() + timeout;

    let stop_all = || {
        #[cfg(windows)]
        if let Some(ref job) = job {
            job.terminate();
        }
        reap_force(&child);
    };

    let stdout = match stdout_rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
        Ok(Ok((_, true))) => {
            stop_all();
            return Err(TimedOutputError::StdoutTooLarge(max_stdout));
        }
        Ok(Ok((bytes, false))) => bytes,
        Ok(Err(err)) => {
            stop_all();
            return Err(TimedOutputError::Read(err));
        }
        Err(_) => {
            stop_all();
            return Err(TimedOutputError::TimedOut);
        }
    };
    let stderr = match stderr_rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
        Ok(Ok((bytes, _))) => bytes,
        Ok(Err(err)) => {
            stop_all();
            return Err(TimedOutputError::Read(err));
        }
        Err(_) => {
            stop_all();
            return Err(TimedOutputError::TimedOut);
        }
    };

    loop {
        match child.lock().ok().map(|mut c| c.as_mut().map(has_exited)) {
            Some(Some(Ok(true))) => break,
            Some(Some(Ok(false))) => {
                if Instant::now() >= deadline {
                    stop_all();
                    return Err(TimedOutputError::TimedOut);
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            _ => {
                stop_all();
                return Err(TimedOutputError::TimedOut);
            }
        }
    }

    let Some(status) = reap(&child) else {
        stop_all();
        return Err(TimedOutputError::TimedOut);
    };
    Ok(Output {
        status,
        stdout,
        stderr,
    })
}

/// Kill the child if it outlives `timeout`. Killing it closes stdout, which
/// ends the caller's read loop — no separate cancellation path needed.
pub(crate) fn watchdog(child: ChildSlot, finished: Arc<AtomicBool>, timeout: Duration) {
    std::thread::spawn(move || {
        let tick = Duration::from_millis(250);
        let mut waited = Duration::ZERO;
        while waited < timeout {
            if finished.load(Ordering::Relaxed) {
                return;
            }
            std::thread::sleep(tick);
            waited += tick;
        }
        if !finished.load(Ordering::Relaxed) {
            reap(&child);
        }
    });
}

/// Stop the child and collect it, so it never leaves a zombie or a stray
/// grandchild behind. Returns its exit status; `None` when the slot was
/// already reaped, which then signals nothing.
pub(crate) fn reap(child: &ChildSlot) -> Option<ExitStatus> {
    // The slot only ever loses its child through `take`, so a poisoned lock
    // still holds the child or nothing; recover so the child is always reaped.
    let mut child = child
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .take()?;
    kill_group(child.id());
    let _ = child.kill();
    child.wait().ok()
}

/// Hard-stop a timed-out child and its process group: `SIGTERM`, brief grace
/// period, then `SIGKILL` to the whole process group before reaping the leader
/// so descendants that ignore `SIGTERM` cannot survive or pin pipe handles.
fn reap_force(child: &ChildSlot) {
    let Some(mut child) = child
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .take()
    else {
        return;
    };
    let pid = child.id();
    kill_group(pid);
    std::thread::sleep(Duration::from_millis(50));
    force_kill_group(pid);
    let _ = child.kill();
    let _ = child.wait();
}

/// Whether the child has exited, without collecting it: the leader must stay
/// unreaped until [`reap`] has signalled its group.
#[cfg(unix)]
fn has_exited(child: &mut Child) -> std::io::Result<bool> {
    // SAFETY: an all-zero `siginfo_t` is a valid out-parameter, and `WNOWAIT`
    // leaves the child waitable, so nothing is collected here.
    let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
    let flags = libc::WEXITED | libc::WNOHANG | libc::WNOWAIT;
    // SAFETY: `info` is a live, writable `siginfo_t` for the whole call.
    if unsafe { libc::waitid(libc::P_PID, child.id(), &mut info, flags) } != 0 {
        return Err(std::io::Error::last_os_error());
    }
    // With `WNOHANG` and nothing to report, `si_pid` stays zero.
    // SAFETY: `waitid` succeeded, so `info` holds a child-status record.
    Ok(unsafe { info.si_pid() } != 0)
}

#[cfg(not(unix))]
fn has_exited(child: &mut Child) -> std::io::Result<bool> {
    // No process groups here (see `kill_group`), so collecting it now is fine.
    child.try_wait().map(|status| status.is_some())
}

/// Signal the child's whole process group (callers spawn with
/// `process_group(0)`). `Child::kill` only reaches the launcher, which on
/// `npx`-based adapters is not the agent.
///
/// A direct `killpg`, never the `kill` binary: on the hosted Ubuntu runner
/// `kill -TERM -<pgid>` issued `kill(-1, SIGTERM)` — every process the user
/// owns, the CI runner included.
#[cfg(unix)]
fn kill_group(pid: u32) {
    let Ok(pgid) = libc::pid_t::try_from(pid) else {
        return;
    };
    // SAFETY: a plain syscall with no memory arguments. Only `reap` /
    // `reap_force` collects the leader, and it signals first, so the unreaped
    // leader still pins `pgid` — it cannot have been reused.
    unsafe { libc::killpg(pgid, libc::SIGTERM) };
}

#[cfg(unix)]
fn force_kill_group(pid: u32) {
    let Ok(pgid) = libc::pid_t::try_from(pid) else {
        return;
    };
    // SAFETY: called before `child.wait()` so the unreaped leader still pins
    // `pgid`, ensuring `SIGKILL` targets only this child's process group.
    unsafe { libc::killpg(pgid, libc::SIGKILL) };
}

#[cfg(not(unix))]
fn kill_group(_pid: u32) {
    // Windows has no process groups here — `Child::kill` on the launcher is all
    // this does, matching the behaviour before process groups existed.
}

#[cfg(not(unix))]
fn force_kill_group(_pid: u32) {}

#[cfg(test)]
mod tests;
