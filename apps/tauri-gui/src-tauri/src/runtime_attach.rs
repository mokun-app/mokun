//! Joining the runtime that already serves a folder. A refused start names it;
//! its lease carries the token and `/health` says what it is. One runtime per
//! folder and mode is the runtime's rule, this module only follows it.

use std::future::Future;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::Value;

use super::{spawn_runtime, RuntimeProcess, SidecarError, SidecarPaths};
use crate::ready_line::{Incumbent, Refusal, RefusalCode, RuntimeStartupPayload};
use crate::runtime_connection::IPC_PROTOCOL_VERSION;

#[cfg(test)]
#[path = "runtime_attach_test.rs"]
mod tests;

/// Starts that may be refused before the folder counts as unreachable. Each
/// refused start has itself waited for the incumbent (`runtime-claim.ts`).
/// @provenance design
const ATTEMPTS: u32 = 3;
/// Pause before the next start. @provenance design
const RETRY_PAUSE: Duration = Duration::from_millis(500);
/// @provenance design The runtime's own health probe is a loopback round trip.
const HEALTH_TIMEOUT: Duration = Duration::from_secs(5);
/// The sandbox floor this shell starts its runtimes with, and the only one it joins.
pub(super) const SANDBOX_FLOOR: &str = "require";

/// Why the incumbent was not joined. The text of each final one starts with its
/// code, which the web side words.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum AttachError {
    /// Worth another start: the incumbent is booting, busy or just left.
    #[error("runtime_unreachable: {0}")]
    NotYet(&'static str),
    #[error(
        "runtime_protocol_mismatch: the runtime of this folder (pid {pid}) speaks protocol \
         {actual}, this app {expected}. Close it and try again."
    )]
    Protocol {
        pid: u32,
        expected: u32,
        actual: u64,
    },
    #[error(
        "runtime_sandbox_floor: the runtime of this folder (pid {pid}) does not require the \
         shell sandbox. Close it and try again."
    )]
    Unconfined { pid: u32 },
}

/// What a lease file tells a client that wants to join.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lease {
    pub pid: u32,
    pub port: u16,
    pub token: String,
    pub instance_id: Option<String>,
    pub build_hash: String,
}

fn text(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)?
        .as_str()
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

fn lease_of(value: &Value, incumbent: &Incumbent) -> Option<Lease> {
    let lease = Lease {
        pid: u32::try_from(value.get("pid")?.as_u64()?).ok()?,
        port: u16::try_from(value.get("port")?.as_u64()?).ok()?,
        token: text(value, "authToken")?,
        instance_id: text(value, "instanceId"),
        build_hash: text(value, "buildHash").unwrap_or_default(),
    };
    let named = lease.pid == incumbent.pid
        && lease.port == incumbent.port
        && lease.instance_id == incumbent.instance_id;
    named.then_some(lease)
}

/// The lease of the named incumbent among the `<hash>-<mode>.json` files; matched
/// by identity, so the folder hash stays the runtime's own.
pub fn find_lease(run_dir: &Path, mode: &str, incumbent: &Incumbent) -> Option<Lease> {
    let suffix = format!("-{mode}.json");
    std::fs::read_dir(run_dir)
        .ok()?
        .filter_map(Result::ok)
        .filter(|entry| entry.file_name().to_string_lossy().ends_with(&suffix))
        .filter_map(|entry| std::fs::read(entry.path()).ok())
        .filter_map(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .find_map(|value| lease_of(&value, incumbent))
}

/// Whether the incumbent may be joined, from its lease and its health answer.
pub fn judge(lease: &Lease, health: &Value) -> Result<RuntimeStartupPayload, AttachError> {
    if health["ok"] != true {
        return Err(AttachError::NotYet(
            "the runtime of this folder is not ready",
        ));
    }
    if text(health, "instanceId") != lease.instance_id {
        return Err(AttachError::NotYet(
            "the runtime of this folder was replaced",
        ));
    }
    let protocol = health["protocolVersion"]
        .as_u64()
        .unwrap_or(IPC_PROTOCOL_VERSION.into());
    if protocol != u64::from(IPC_PROTOCOL_VERSION) {
        return Err(AttachError::Protocol {
            pid: lease.pid,
            expected: IPC_PROTOCOL_VERSION,
            actual: protocol,
        });
    }
    if health["sandboxFloor"] != SANDBOX_FLOOR {
        return Err(AttachError::Unconfined { pid: lease.pid });
    }
    Ok(RuntimeStartupPayload {
        port: lease.port,
        pid: lease.pid,
        token: lease.token.clone(),
        build_hash: lease.build_hash.clone(),
    })
}

async fn health(lease: &Lease) -> Option<Value> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(HEALTH_TIMEOUT)
        .build()
        .ok()?;
    let response = client
        .get(format!("http://127.0.0.1:{}/health", lease.port))
        .header("X-Mokun-Token", &lease.token)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.json().await.ok()
}

/// The coordinates of the incumbent a refusal names.
pub async fn join(
    refusal: &Refusal,
    run_dir: &Path,
    mode: &str,
) -> Result<RuntimeStartupPayload, AttachError> {
    let serving = refusal.code == RefusalCode::AlreadyRunning;
    let Some(incumbent) = refusal.incumbent.as_ref().filter(|_| serving) else {
        return Err(AttachError::NotYet(
            "another start of this folder is under way",
        ));
    };
    let lease = find_lease(run_dir, mode, incumbent)
        .ok_or(AttachError::NotYet("the lease of the runtime is gone"))?;
    let answer = health(&lease).await.ok_or(AttachError::NotYet(
        "the runtime of this folder does not answer",
    ))?;
    judge(&lease, &answer)
}

/// `<home>/.mokun/run` (core `getRuntimeRunDir`), with the home Node's `os.homedir()` reads.
fn run_dir() -> Option<PathBuf> {
    let variable = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(variable)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(dirs::home_dir)
        .map(|home| home.join(".mokun").join("run"))
}

/// Starts through `spawn`; a refused start joins the incumbent or, while that
/// one is not ready, starts again a bounded number of times.
pub async fn start_or_join<S, F>(
    mut spawn: S,
    run_dir: &Path,
    mode: &str,
) -> Result<RuntimeProcess, SidecarError>
where
    S: FnMut() -> F,
    F: Future<Output = Result<RuntimeProcess, SidecarError>>,
{
    let mut attempt = 1;
    loop {
        let refusal = match spawn().await {
            Err(SidecarError::Refused(refusal)) => refusal,
            other => return other,
        };
        match join(&refusal, run_dir, mode).await {
            Ok(payload) => return Ok(RuntimeProcess::attached(payload)),
            Err(AttachError::NotYet(why)) if attempt < ATTEMPTS => {
                crate::runtime_log::sidecar_event(&format!("not attached yet: {why}"));
                attempt += 1;
                tokio::time::sleep(RETRY_PAUSE).await;
            }
            Err(error) => return Err(error.into()),
        }
    }
}

/// The build the staged bundle would run, as its manifest says.
fn bundle_build_hash(bundle_root: &Path) -> Option<String> {
    let bytes = std::fs::read(bundle_root.join("manifest.json")).ok()?;
    text(&serde_json::from_slice(&bytes).ok()?, "buildHash")
}

/// The desktop runtime of `workspace_root`: a new one, or the one already there.
pub async fn start_runtime(
    paths: &SidecarPaths,
    workspace_root: &Path,
    surface_mode: &str,
) -> Result<RuntimeProcess, SidecarError> {
    // Without a home directory no lease is found, and the refusal ends as unreachable.
    let run_dir = run_dir().unwrap_or_default();
    // The mode the runtime files its lease under (`boot-claim.ts`).
    let mode = if surface_mode == "chat" {
        "chat"
    } else {
        "code"
    };
    let process = start_or_join(
        || spawn_runtime(paths, workspace_root, surface_mode, 0),
        &run_dir,
        mode,
    )
    .await?;
    if process.is_attached() {
        let payload = process.payload();
        let own = bundle_build_hash(&paths.bundle_root);
        let drift = own.is_some_and(|own| own != payload.build_hash);
        crate::runtime_log::sidecar_event(&format!(
            "attached to runtime pid={} build={}{}",
            payload.pid,
            payload.build_hash,
            if drift { " (another build)" } else { "" }
        ));
    }
    Ok(process)
}
