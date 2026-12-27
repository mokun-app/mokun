//! Descendant cleanup on unix (Linux primary; macOS shares this code path).
//!
//! The runtime child is placed in its own process group at spawn, so a single
//! group signal reaches npm scripts, dev servers, and other descendants. A
//! process group is *process lifetime management*, not a workspace security
//! sandbox — confinement stays in the runtime's shell-sandbox owner.

use std::io;
use std::os::unix::process::CommandExt;
use std::time::Duration;
use tokio::process::Child;

/// Configure `command` to start a new process group. Call before spawn.
pub fn prepare(command: &mut std::process::Command) {
    // SAFETY: `pre_exec` runs between fork and exec; `setpgid` is
    // async-signal-safe and touches no shared allocator state.
    unsafe {
        command.pre_exec(|| {
            if libc::setpgid(0, 0) == -1 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
    }
}

pub struct ProcessGuard {
    pgid: i32,
    armed: bool,
}

impl Drop for ProcessGuard {
    fn drop(&mut self) {
        // Managed Tauri state may be dropped during synchronous app exit. The
        // normal async stop path already performed graceful termination; this
        // is the fail-safe for forceful process-group cleanup.
        if self.armed {
            unsafe {
                libc::kill(-self.pgid, libc::SIGKILL);
            }
        }
    }
}

impl ProcessGuard {
    pub fn attach(child: &Child) -> io::Result<Self> {
        let pid = child
            .id()
            .ok_or_else(|| io::Error::other("runtime process already exited"))?;
        Ok(Self {
            pgid: pid as i32,
            armed: true,
        })
    }

    /// The group outlives this guard: its runtime belongs to its clients now.
    pub fn disarm(&mut self) {
        self.armed = false;
    }

    /// `SIGTERM` the whole group, wait `grace`, then `SIGKILL` survivors.
    pub async fn terminate(&self, grace: Duration) {
        // SAFETY: `kill` with a negative pid signals the process group; a
        // missing group is reported through the return value and ignored.
        unsafe {
            libc::kill(-self.pgid, libc::SIGTERM);
        }
        tokio::time::sleep(grace).await;
        // SAFETY: as above. Escalation is intentional.
        unsafe {
            libc::kill(-self.pgid, libc::SIGKILL);
        }
    }
}
