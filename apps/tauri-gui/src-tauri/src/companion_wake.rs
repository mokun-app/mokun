//! The wake loop: while the companion runs, a paired phone that finds no runtime behind the
//! gateway queues a wake request, and this shell long-polls the companion's admin route
//! (`GET /api/companion/wake`, owner `packages/runtime/src/ipc/companion-registry.ts`) to start
//! the runtime it names. The start goes through `keep_alive` and never switches the window.

use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Manager};

use crate::companion::CompanionManager;
use crate::companion_admin::{self, AdminTarget};

/// The longest pause between failed polls.
/// @provenance design
const BACKOFF_CAP: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WakeMode {
    Chat,
    /// The code runtime of a repo root.
    Code,
}

impl WakeMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            WakeMode::Chat => "chat",
            WakeMode::Code => "code",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WakeRequest {
    pub workspace: String,
    pub mode: WakeMode,
}

/// The requests of one reply. An entry with an unknown mode or no workspace is skipped: a newer
/// runtime may add modes this shell does not know.
pub fn parse_requests(reply: &Value) -> Vec<WakeRequest> {
    reply
        .get("requests")
        .and_then(Value::as_array)
        .map(|entries| {
            entries
                .iter()
                .filter_map(|entry| {
                    let mode = match entry.get("mode").and_then(Value::as_str)? {
                        "chat" => WakeMode::Chat,
                        "code" => WakeMode::Code,
                        _ => return None,
                    };
                    let workspace = entry.get("workspace").and_then(Value::as_str)?;
                    (!workspace.is_empty()).then(|| WakeRequest {
                        workspace: workspace.to_owned(),
                        mode,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// The pause after `failures` failed polls in a row: 2^failures seconds up to the cap.
pub fn backoff(failures: u32) -> Duration {
    Duration::from_secs(2u64.saturating_pow(failures)).min(BACKOFF_CAP)
}

/// The running poll task; one at a time, ended with the companion.
#[derive(Default)]
pub struct WakeLoop {
    task: Mutex<Option<JoinHandle<()>>>,
}

impl WakeLoop {
    fn slot(&self) -> std::sync::MutexGuard<'_, Option<JoinHandle<()>>> {
        self.task
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
    }

    pub fn cancel(&self) {
        if let Some(task) = self.slot().take() {
            task.abort();
        }
    }

    /// Replaces any earlier loop with a fresh one.
    pub fn restart(&self, app: &AppHandle) {
        let task = tauri::async_runtime::spawn(run(app.clone()));
        if let Some(old) = self.slot().replace(task) {
            old.abort();
        }
    }
}

/// Polls until the companion is not running any more; backs off while the runtime errors.
async fn run(app: AppHandle) {
    let mut failures: u32 = 0;
    loop {
        let manager = app.state::<CompanionManager>();
        let Ok((port, token, fingerprint)) = manager.admin_session() else {
            return;
        };
        let target = AdminTarget {
            port,
            token: &token,
            fingerprint: &fingerprint,
        };
        match companion_admin::poll_wake(&target).await {
            Ok(reply) => {
                failures = 0;
                for request in parse_requests(&reply) {
                    let app = app.clone();
                    tauri::async_runtime::spawn(async move {
                        crate::keep_alive::wake_for_phone(
                            &app,
                            request.mode.as_str(),
                            &request.workspace,
                        )
                        .await;
                    });
                }
            }
            Err(error) => {
                failures = failures.saturating_add(1);
                eprintln!("[companion] wake poll failed: {error}");
                tokio::time::sleep(backoff(failures)).await;
            }
        }
    }
}
