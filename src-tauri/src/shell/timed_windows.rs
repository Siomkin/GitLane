//! Windows Job Object guard (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) so a
//! timed-out child process and all of its descendants (SSH, credential
//! helpers) are terminated together when the job is terminated or dropped.

use std::os::windows::io::AsRawHandle;
use std::process::Child;
use std::ptr;

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject, TerminateJobObject,
};

/// RAII handle to an anonymous Windows Job Object configured with
/// `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
pub(super) struct WindowsJob(HANDLE);

impl WindowsJob {
    /// Create a job object that automatically terminates all assigned
    /// processes when the job handle is closed.
    pub(super) fn new_kill_on_close() -> Option<Self> {
        // SAFETY: Passing null security attributes and null name creates an
        // anonymous job object owned by this process.
        let handle = unsafe { CreateJobObjectW(ptr::null(), ptr::null()) };
        if handle.is_null() {
            return None;
        }
        let job = Self(handle);

        // SAFETY: `JOBOBJECT_EXTENDED_LIMIT_INFORMATION` is a plain Win32 POD
        // struct where all-zero is a valid initial state.
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

        let Ok(info_len) =
            u32::try_from(std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>())
        else {
            return None;
        };

        // SAFETY: `job.0` is a valid job handle, `info` is properly initialized
        // and aligned for `JobObjectExtendedLimitInformation`, and `info_len`
        // matches its exact byte size.
        let ok = unsafe {
            SetInformationJobObject(
                job.0,
                JobObjectExtendedLimitInformation,
                (&raw const info).cast(),
                info_len,
            )
        };
        if ok == 0 {
            return None;
        }
        Some(job)
    }

    /// Assign `child` (and by inheritance any descendants it spawns) to this job.
    pub(super) fn assign_child(&self, child: &Child) -> bool {
        let process_handle = child.as_raw_handle();
        // SAFETY: `self.0` is a valid job handle and `process_handle` is the
        // live process handle owned by `child`.
        unsafe { AssignProcessToJobObject(self.0, process_handle) != 0 }
    }

    /// Terminate every process currently assigned to this job.
    pub(super) fn terminate(&self) {
        // SAFETY: `self.0` is a valid job handle owned by `self`.
        let _ = unsafe { TerminateJobObject(self.0, 1) };
    }
}

impl Drop for WindowsJob {
    fn drop(&mut self) {
        // SAFETY: `self.0` is a valid, non-null handle owned exclusively by
        // `self` and closed exactly once here.
        let _ = unsafe { CloseHandle(self.0) };
    }
}
