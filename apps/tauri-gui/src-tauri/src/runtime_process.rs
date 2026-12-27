//! The handle of one runtime this shell works with: spawned here and therefore
//! owned, or attached to one that already served the folder. Which of the two is
//! decided here only; an attached runtime is never signalled.

use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::time::Duration;

use tokio::process::Child;

use super::STOP_GRACE;
use crate::process::ProcessGuard;
use crate::ready_line::RuntimeStartupPayload;

// The kill paths are exercised with unix processes and signals.
#[cfg(all(test, unix))]
#[path = "runtime_process_test.rs"]
mod tests;

/// How long a Windows runtime asked to stop (stdin closed) gets before its job
/// is terminated: its own shutdown deadline is 3 s.
#[cfg(windows)]
const WINDOWS_STOP_REQUEST_GRACE: Duration = Duration::from_millis(3_500);
/// How long `releaseRuntime` may take before the runtime is terminated instead.
/// @provenance design One loopback round trip, short enough to fit the exit-time bound.
const RELEASE_TIMEOUT: Duration = Duration::from_millis(1_500);
/// How long a look at an attached runtime's port waits.
/// @provenance design A loopback listener accepts at once, however busy its process is.
const LISTENER_PROBE_TIMEOUT: Duration = Duration::from_millis(500);

/// A child that is killed when dropped, until it is let go. `kill_on_drop` of
/// tokio cannot be taken back after the spawn, so it is not used.
pub(super) struct OwnedChild(Option<Child>);

impl OwnedChild {
    pub(super) fn new(child: Child) -> Self {
        Self(Some(child))
    }

    pub(super) fn get_mut(&mut self) -> Option<&mut Child> {
        self.0.as_mut()
    }

    /// Drops the handle and its stdin, never the process; tokio reaps it later.
    fn let_go(mut self) {
        drop(self.0.take());
    }
}

impl Drop for OwnedChild {
    fn drop(&mut self) {
        if let Some(child) = &mut self.0 {
            let _ = child.start_kill();
        }
    }
}

struct Spawned {
    child: OwnedChild,
    guard: ProcessGuard,
    /// Whether stopping first offers the runtime to its other clients. Never for
    /// the companion: switching it off must close its listener.
    releasable: bool,
}

impl Spawned {
    fn exit_code(&mut self) -> Option<Option<i32>> {
        match self.child.get_mut()?.try_wait() {
            Ok(Some(status)) => Some(status.code()),
            Ok(None) => None,
            // An unreadable status is treated as exited: the owner must not
            // keep advertising a listener it cannot vouch for.
            Err(_) => Some(None),
        }
    }

    async fn terminate(&mut self) {
        // Windows has no SIGTERM: closing the runtime's stdin is the stop
        // request, so it can release what its sandboxed commands hold before
        // the job is terminated.
        #[cfg(windows)]
        if let Some(child) = self.child.get_mut() {
            drop(child.stdin.take());
            let _ = tokio::time::timeout(WINDOWS_STOP_REQUEST_GRACE, child.wait()).await;
        }
        self.guard.terminate(STOP_GRACE).await;
        if let Some(child) = self.child.get_mut() {
            let _ = child.start_kill();
            let _ = child.wait().await;
        }
    }

    /// Disarms both kill paths: the process guard and the child's drop.
    fn let_go(mut self) {
        self.guard.disarm();
        self.child.let_go();
    }
}

enum Hold {
    /// Boxed: a child handle is large on Windows.
    Spawned(Box<Spawned>),
    Attached,
}

pub struct RuntimeProcess {
    payload: RuntimeStartupPayload,
    hold: Hold,
}

impl RuntimeProcess {
    pub(super) fn spawned(
        child: OwnedChild,
        guard: ProcessGuard,
        payload: RuntimeStartupPayload,
        releasable: bool,
    ) -> Self {
        Self {
            payload,
            hold: Hold::Spawned(Box::new(Spawned {
                child,
                guard,
                releasable,
            })),
        }
    }

    pub(super) fn attached(payload: RuntimeStartupPayload) -> Self {
        Self {
            payload,
            hold: Hold::Attached,
        }
    }

    pub fn payload(&self) -> &RuntimeStartupPayload {
        &self.payload
    }

    pub fn is_attached(&self) -> bool {
        matches!(self.hold, Hold::Attached)
    }

    /// `RuntimeConnectionInfo.ownership`.
    pub fn ownership(&self) -> &'static str {
        if self.is_attached() {
            "attached"
        } else {
            "owned"
        }
    }

    /// Non-blocking exit probe: `Some(code)` once the runtime is gone (`None`
    /// inside when it was killed by a signal or is not this shell's child),
    /// `None` while running.
    pub fn try_exit_code(&mut self) -> Option<Option<i32>> {
        match &mut self.hold {
            Hold::Spawned(spawned) => spawned.exit_code(),
            Hold::Attached => (!listens(self.payload.port)).then_some(None),
        }
    }

    /// Whether stopping it would lose work: only a live spawned one is ended by
    /// `stop`, and it is asked what `holds_work` asks a parked one.
    pub async fn stop_would_lose_work(&mut self) -> bool {
        if self.is_attached() || self.try_exit_code().is_some() {
            return false;
        }
        match crate::runtime_pool::probe_client() {
            Some(client) => {
                let payload = &self.payload;
                crate::runtime_pool::holds_work(&client, payload.port, &payload.token).await
            }
            None => true,
        }
    }

    /// Ends this shell's use of the runtime; the caller has closed its sockets to
    /// it. A spawned one that other clients still use stays up for them, any
    /// other spawned one is terminated, an attached one is left alone.
    pub async fn stop(&mut self) {
        let Hold::Spawned(spawned) = &mut self.hold else {
            return;
        };
        let offer = spawned.releasable && spawned.exit_code().is_none();
        if !(offer && release(&self.payload).await) {
            spawned.terminate().await;
        } else if let Hold::Spawned(spawned) = std::mem::replace(&mut self.hold, Hold::Attached) {
            crate::runtime_log::sidecar_event(&format!(
                "runtime pid={} stays for its other clients",
                self.payload.pid
            ));
            spawned.let_go();
        }
    }
}

fn listens(port: u16) -> bool {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    TcpStream::connect_timeout(&address, LISTENER_PROBE_TIMEOUT).is_ok()
}

/// `releaseRuntime`: true only when the runtime says it stays up for others.
async fn release(payload: &RuntimeStartupPayload) -> bool {
    let answer = async {
        let client = reqwest::Client::builder()
            .no_proxy()
            .timeout(RELEASE_TIMEOUT)
            .build()
            .ok()?;
        let response = client
            .post(format!("http://127.0.0.1:{}/api/action", payload.port))
            .header("X-Mokun-Token", &payload.token)
            .json(&serde_json::json!({ "id": "tauri-release", "method": "releaseRuntime" }))
            .send()
            .await
            .ok()?;
        response.json::<serde_json::Value>().await.ok()
    };
    answer
        .await
        .is_some_and(|envelope| envelope["result"]["kept"] == true)
}
