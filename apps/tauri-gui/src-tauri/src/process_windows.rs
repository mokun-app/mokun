//! Descendant cleanup on Windows via Job Objects.
//!
//! The child is assigned to a job configured with
//! `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, so terminating the job (or dropping
//! the handle) reaps every descendant. A Job Object is process lifetime
//! management, not a workspace security sandbox.
//!
//! NOTE (Phase 0): this module cannot be compiled or exercised on macOS; it
//! requires Windows target evidence before it is claimed supported.

use std::io;
use std::time::Duration;
use tokio::process::Child;
use win32job::{ExtendedLimitInfo, Job};

// `win32job` 2.x no longer wraps job termination, so the one call we need is
// declared directly. The process handle comes from the child tokio already
// owns (no `OpenProcess`, so no PID race and no access-right negotiation).
#[link(name = "kernel32")]
extern "system" {
    fn TerminateJobObject(job: isize, exit_code: u32) -> i32;
}

pub struct ProcessGuard {
    job: Option<Job>,
}

impl ProcessGuard {
    /// Best-effort descendant cleanup. A Job Object is not a security
    /// boundary, so failing to set one up must never stop the runtime from
    /// starting (and must never masquerade as a connection failure).
    pub fn attach(child: &Child) -> io::Result<Self> {
        let Some(handle) = child.raw_handle() else {
            return Ok(Self { job: None });
        };
        let job = match Job::create() {
            Ok(job) => job,
            Err(error) => {
                eprintln!(
                    "[process] job object create failed; descendant cleanup disabled: {error}"
                );
                return Ok(Self { job: None });
            }
        };
        if let Ok(mut info) = job.query_extended_limit_info() {
            info.limit_kill_on_job_close();
            if let Err(error) = job.set_extended_limit_info(&info) {
                eprintln!("[process] kill-on-close not set: {error}");
            }
        }
        if let Err(error) = job.assign_process(handle as isize) {
            eprintln!("[process] job assignment failed; descendant cleanup disabled: {error}");
            return Ok(Self { job: None });
        }
        Ok(Self { job: Some(job) })
    }

    /// The processes outlive this guard: kill-on-close is lifted before the handle closes.
    pub fn disarm(&mut self) {
        let Some(job) = self.job.take() else {
            return;
        };
        if let Err(error) = job.set_extended_limit_info(&ExtendedLimitInfo::new()) {
            eprintln!("[process] kill-on-close not lifted; the job stays open: {error}");
            // Closing the handle would kill a runtime other clients use.
            std::mem::forget(job);
        }
    }

    pub async fn terminate(&self, _grace: Duration) {
        let Some(job) = &self.job else {
            return;
        };
        // SAFETY: `handle()` is the live job handle owned by `job`, which was
        // configured `KILL_ON_JOB_CLOSE`, so termination reaps descendants.
        let terminated = unsafe { TerminateJobObject(job.handle(), 1) };
        if terminated == 0 {
            let error = io::Error::last_os_error();
            eprintln!("[process] job termination failed; descendants end with the job: {error}");
        }
    }
}
