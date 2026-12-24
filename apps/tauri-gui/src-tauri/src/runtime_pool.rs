//! Warm pool of runtimes (Swift `RuntimeManager` pool + `RuntimePoolSizing`).
//!
//! A runtime serves exactly one workspace; the chat runtime's is the one Chat Workspace, so its
//! path is a unique key. Opening another workspace or surface
//! parks the runtime in front here instead of stopping it, so a chat running
//! there keeps running and coming back attaches at once. The pool is bounded
//! by the machine's memory and never lets go of a runtime that is mid-run:
//! the runtime itself is asked (`GET /api/state`, its `sessionActivity`).
//! The same probe gives the Code sidebar the activity of the chats in the
//! parked runtimes. Lifecycle only: what a chat is doing is the runtime's.

use std::collections::HashSet;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::keep_alive::{same_path, KeepAliveRuntimes, KEEP_ALIVE_RESYNC_EVENT};
use crate::sidecar::RuntimeProcess;
use crate::terminal_runtimes::TerminalRuntimes;
use crate::AppState;

/// The runtime in front plus one parked: the pool never shrinks below what a switch back needs warm.
/// @provenance design
pub const FLOOR_SLOTS: usize = 2;
/// @provenance cap: past it the extra warm runtimes buy no faster switch, only memory.
pub const CEILING_SLOTS: usize = 8;
/// The pool may cost this share of the machine's memory, as a divisor. @provenance design
pub const MEMORY_SHARE_DIVISOR: u64 = 8;
/// Until a pooled runtime has been measured: the upper end of the 370 to 510 MB a runtime held on a development Mac. @provenance measured
pub const ESTIMATED_FOOTPRINT: u64 = 512 * 1024 * 1024;
/// @provenance design: a runtime that has not answered by then counts as busy.
pub const BUSY_PROBE_TIMEOUT: Duration = Duration::from_secs(2);

/// Slots of the pool, the runtime in front included: `physical_memory / MEMORY_SHARE_DIVISOR`
/// divided by the footprint of the heaviest pooled runtime (`ESTIMATED_FOOTPRINT` while none is
/// measured), held between the floor and the ceiling. Unknown memory keeps the floor.
pub fn capacity(physical_memory: Option<u64>, observed_footprints: &[u64]) -> usize {
    let Some(memory) = physical_memory else {
        return FLOOR_SLOTS;
    };
    let footprint = observed_footprints
        .iter()
        .copied()
        .max()
        .unwrap_or(ESTIMATED_FOOTPRINT)
        .max(1);
    let slots = usize::try_from((memory / MEMORY_SHARE_DIVISOR) / footprint).unwrap_or(usize::MAX);
    slots.clamp(FLOOR_SLOTS, CEILING_SLOTS)
}

/// The parked runtimes to let go so at most `keeping` stay: least recently used first, never one
/// in `busy`.
pub fn victims(
    entries: &[(String, Instant)],
    keeping: usize,
    busy: &HashSet<String>,
) -> Vec<String> {
    let mut idle: Vec<&(String, Instant)> = entries
        .iter()
        .filter(|(key, _)| !busy.contains(key))
        .collect();
    let excess = entries.len().saturating_sub(keeping).min(idle.len());
    idle.sort_by_key(|(_, last_used)| *last_used);
    idle.into_iter()
        .take(excess)
        .map(|(key, _)| key.clone())
        .collect()
}

/// A chat is generating, or is parked on the user's approval or answer: stopping the runtime loses
/// the run. `None` when the snapshot has no activity map.
pub fn is_busy(state: &serde_json::Value) -> Option<bool> {
    let activity = state.get("sessionActivity")?.as_object()?;
    Some(activity.values().any(|row| {
        ["generating", "pendingPermission", "pendingUserInput"]
            .iter()
            .any(|key| row.get(*key).and_then(serde_json::Value::as_bool) == Some(true))
    }))
}

/// Whether the runtime that leaves the front is parked warm (else stopped): it is alive, the
/// switch is not a forced restart, and it is one of the two surfaces that serve a workspace.
pub fn should_park(surface: &str, alive: bool, force_restart: bool) -> bool {
    alive && !force_restart && matches!(surface, "code" | "chat")
}

/// Whether a parked runtime of the target's surface is taken instead of spawning a new one.
pub fn should_take_parked(surface: &str, force_restart: bool) -> bool {
    !force_restart && matches!(surface, "code" | "chat")
}

/// Whether a parked runtime of `parked_surface` for `parked_path` is the one that serves `surface`
/// at `path`: the keep-alive sync starts no background twin for it.
pub fn parked_serves(parked: (&str, &str), path: &str, surface: &str) -> bool {
    parked.1 == surface && same_path(parked.0, path)
}

/// What the probe of one runtime that is not in front reports to the Code sidebar.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceRuntimeState {
    /// The workspace the runtime serves (its display path).
    pub workspace: String,
    /// A parked runtime: opening the workspace attaches at once. False: a background runtime
    /// kept for the workspace's agents, which a switch takes over.
    pub pooled: bool,
    /// A chat is mid-run; also true when the runtime did not answer (it may still be working).
    pub busy: bool,
    /// The runtime's own `sessionActivity` and `unseenCompletions`, as it sent them.
    pub session_activity: serde_json::Value,
    pub unseen_completions: serde_json::Value,
}

/// The probe result of one runtime from its `/api/state` snapshot (`None`: no answer).
pub fn runtime_state(
    workspace: &str,
    pooled: bool,
    snapshot: Option<&serde_json::Value>,
) -> WorkspaceRuntimeState {
    let field = |key: &str| {
        snapshot
            .and_then(|state| state.get(key))
            .cloned()
            .unwrap_or(serde_json::Value::Null)
    };
    WorkspaceRuntimeState {
        workspace: workspace.to_owned(),
        pooled,
        busy: snapshot.and_then(is_busy) != Some(false),
        session_activity: field("sessionActivity"),
        unseen_completions: field("unseenCompletions"),
    }
}

struct Parked {
    process: RuntimeProcess,
    workspace: String,
    surface: String,
    last_used: Instant,
}

/// The runtimes that are not in front, by workspace and surface.
#[derive(Default)]
pub struct RuntimePool {
    parked: Vec<Parked>,
}

/// Where one runtime listens: what a probe needs.
#[derive(Debug, Clone)]
pub struct Endpoint {
    pub workspace: String,
    pub port: u16,
    pub token: String,
}

impl RuntimePool {
    /// Stops and forgets the parked runtimes that exited on their own.
    async fn drop_exited(&mut self) {
        let mut index = 0;
        while index < self.parked.len() {
            if self.parked[index].process.try_exit_code().is_some() {
                let mut gone = self.parked.remove(index);
                gone.process.stop().await;
            } else {
                index += 1;
            }
        }
    }

    pub fn park(&mut self, process: RuntimeProcess, workspace: String, surface: String) {
        self.parked.push(Parked {
            process,
            workspace,
            surface,
            last_used: Instant::now(),
        });
    }

    /// The live parked runtime of `workspace` on `surface`, taken out of the pool.
    pub async fn take(&mut self, workspace: &str, surface: &str) -> Option<RuntimeProcess> {
        self.drop_exited().await;
        let index = self.parked.iter().position(|parked| {
            parked_serves((&parked.workspace, &parked.surface), workspace, surface)
        })?;
        Some(self.parked.remove(index).process)
    }

    /// Whether a runtime of `surface` is parked for `workspace` (it serves that workspace's agents).
    pub fn contains(&self, workspace: &str, surface: &str) -> bool {
        self.parked
            .iter()
            .any(|parked| parked_serves((&parked.workspace, &parked.surface), workspace, surface))
    }

    fn len(&self) -> usize {
        self.parked.len()
    }

    /// Every parked runtime, the chat one included: the trim probes them all for mid-run chats.
    fn endpoints(&self) -> Vec<Endpoint> {
        self.endpoints_where(|_| true)
    }

    /// The parked code runtimes: what the Code sidebar lists (a parked chat runtime is no workspace there).
    pub fn code_endpoints(&self) -> Vec<Endpoint> {
        self.endpoints_where(|parked| parked.surface == "code")
    }

    fn endpoints_where(&self, keep: impl Fn(&Parked) -> bool) -> Vec<Endpoint> {
        self.parked
            .iter()
            .filter(|parked| keep(parked))
            .map(|parked| Endpoint {
                workspace: parked.workspace.clone(),
                port: parked.process.payload().port,
                token: parked.process.payload().token.clone(),
            })
            .collect()
    }

    fn entries(&self) -> Vec<(String, Instant)> {
        self.parked
            .iter()
            .map(|parked| (parked.workspace.clone(), parked.last_used))
            .collect()
    }

    fn footprints(&self) -> Vec<u64> {
        self.parked
            .iter()
            .filter_map(|parked| footprint(parked.process.payload().pid))
            .collect()
    }

    /// Stops the parked runtime of `workspace` (a path serves one surface); false when none is parked.
    pub async fn stop(&mut self, workspace: &str) -> bool {
        let Some(index) = self
            .parked
            .iter()
            .position(|parked| same_path(&parked.workspace, workspace))
        else {
            return false;
        };
        let mut gone = self.parked.remove(index);
        gone.process.stop().await;
        true
    }

    pub async fn stop_all(&mut self) {
        for mut parked in self.parked.drain(..) {
            parked.process.stop().await;
        }
    }
}

/// The resident memory of a runtime process, where the platform tells it cheaply.
fn footprint(pid: u32) -> Option<u64> {
    #[cfg(target_os = "linux")]
    {
        let statm = std::fs::read_to_string(format!("/proc/{pid}/statm")).ok()?;
        let resident: u64 = statm.split_whitespace().nth(1)?.parse().ok()?;
        // SAFETY: `sysconf` reads a constant of the running system.
        let page = unsafe { libc::sysconf(libc::_SC_PAGESIZE) };
        u64::try_from(page).ok().map(|page| resident * page)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = pid;
        None
    }
}

/// The machine's physical memory in bytes.
pub fn physical_memory() -> Option<u64> {
    #[cfg(unix)]
    {
        // SAFETY: `sysconf` reads constants of the running system.
        let (pages, page) = unsafe {
            (
                libc::sysconf(libc::_SC_PHYS_PAGES),
                libc::sysconf(libc::_SC_PAGESIZE),
            )
        };
        let pages = u64::try_from(pages).ok()?;
        let page = u64::try_from(page).ok()?;
        pages.checked_mul(page)
    }
    #[cfg(windows)]
    {
        #[repr(C)]
        struct MemoryStatusEx {
            length: u32,
            memory_load: u32,
            total_phys: u64,
            avail_phys: u64,
            total_page_file: u64,
            avail_page_file: u64,
            total_virtual: u64,
            avail_virtual: u64,
            avail_extended_virtual: u64,
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn GlobalMemoryStatusEx(buffer: *mut MemoryStatusEx) -> i32;
        }
        let mut status = MemoryStatusEx {
            length: std::mem::size_of::<MemoryStatusEx>() as u32,
            memory_load: 0,
            total_phys: 0,
            avail_phys: 0,
            total_page_file: 0,
            avail_page_file: 0,
            total_virtual: 0,
            avail_virtual: 0,
            avail_extended_virtual: 0,
        };
        // SAFETY: `status` is a correctly sized MEMORYSTATUSEX with `dwLength` set.
        let ok = unsafe { GlobalMemoryStatusEx(&mut status) } != 0;
        ok.then_some(status.total_phys)
    }
}

fn probe_client() -> Option<reqwest::Client> {
    reqwest::Client::builder()
        .no_proxy()
        .timeout(BUSY_PROBE_TIMEOUT)
        .build()
        .ok()
}

/// The `/api/state` snapshot of one runtime, or `None` when it does not answer in time.
pub async fn fetch_state(
    client: &reqwest::Client,
    port: u16,
    token: &str,
) -> Option<serde_json::Value> {
    let response = client
        .get(format!("http://127.0.0.1:{port}/api/state"))
        .header("X-Mokun-Token", token)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.json::<serde_json::Value>().await.ok()
}

/// The parked runtimes a typed-into terminal shell holds: never let go, however full the pool.
fn held_by_terminals(app: &AppHandle, endpoints: &[Endpoint]) -> HashSet<String> {
    let terminals = app.state::<TerminalRuntimes>();
    endpoints
        .iter()
        .filter(|endpoint| terminals.holds(endpoint.port, &endpoint.token))
        .map(|endpoint| endpoint.workspace.clone())
        .collect()
}

/// Lets go of the parked runtimes past the pool's capacity, never one that is mid-run or that a
/// terminal holds. Only the would-be victims are asked; a busy one is replaced by the next
/// idle candidate. The pool lock is held throughout, so a switch never takes a runtime that is
/// being stopped.
pub async fn trim(app: AppHandle) {
    let state = app.state::<AppState>();
    let mut pool = state.pool.lock().await;
    pool.drop_exited().await;
    let keeping = capacity(physical_memory(), &pool.footprints()).saturating_sub(1);
    if pool.len() <= keeping {
        return;
    }
    let endpoints = pool.endpoints();
    let entries = pool.entries();
    let client = probe_client();
    let mut busy = held_by_terminals(&app, &endpoints);
    let mut asked: HashSet<String> = HashSet::new();
    let chosen = loop {
        let candidates = victims(&entries, keeping, &busy);
        let unasked: Vec<String> = candidates
            .iter()
            .filter(|key| !asked.contains(*key))
            .cloned()
            .collect();
        if unasked.is_empty() {
            break candidates;
        }
        for key in unasked {
            asked.insert(key.clone());
            let endpoint = endpoints.iter().find(|endpoint| endpoint.workspace == key);
            let snapshot = match (&client, endpoint) {
                (Some(client), Some(endpoint)) => {
                    fetch_state(client, endpoint.port, &endpoint.token).await
                }
                _ => None,
            };
            if snapshot.as_ref().and_then(is_busy) != Some(false) {
                busy.insert(key);
            }
        }
    };
    if chosen.is_empty() {
        return;
    }
    for workspace in &chosen {
        pool.stop(workspace).await;
    }
    drop(pool);
    // A workspace whose agents the parked runtime served may need a background one now.
    let _ = app.emit(KEEP_ALIVE_RESYNC_EVENT, ());
}

/// Every code runtime of another workspace than the one in front: the parked ones and the
/// background runtimes kept for agents, each asked for its chats' activity.
#[tauri::command]
pub async fn probe_workspace_runtimes(
    state: State<'_, AppState>,
    keep_alive: State<'_, KeepAliveRuntimes>,
) -> Result<Vec<WorkspaceRuntimeState>, String> {
    let parked = state.pool.lock().await.code_endpoints();
    let mut targets: Vec<(Endpoint, bool)> = parked
        .into_iter()
        .map(|endpoint| (endpoint, true))
        .collect();
    for endpoint in keep_alive.code_endpoints().await {
        if !targets
            .iter()
            .any(|(known, _)| same_path(&known.workspace, &endpoint.workspace))
        {
            targets.push((endpoint, false));
        }
    }
    let client = probe_client().ok_or_else(|| "probe client unavailable".to_owned())?;
    let probes = targets.iter().map(|(endpoint, pooled)| {
        let client = &client;
        async move {
            let snapshot = fetch_state(client, endpoint.port, &endpoint.token).await;
            runtime_state(&endpoint.workspace, *pooled, snapshot.as_ref())
        }
    });
    Ok(futures_util::future::join_all(probes).await)
}

/// "Put to sleep": stops the parked runtime of `workspace` unless a chat there is mid-run or a
/// terminal holds it (an error says so). False when none was parked.
#[tauri::command]
pub async fn sleep_workspace_runtime(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace: String,
) -> Result<bool, String> {
    let mut pool = state.pool.lock().await;
    let Some(endpoint) = pool
        .code_endpoints()
        .into_iter()
        .find(|endpoint| same_path(&endpoint.workspace, &workspace))
    else {
        return Ok(false);
    };
    if app
        .state::<TerminalRuntimes>()
        .holds(endpoint.port, &endpoint.token)
    {
        return Err("a terminal in this workspace is running".to_owned());
    }
    let client = probe_client().ok_or_else(|| "probe client unavailable".to_owned())?;
    let snapshot = fetch_state(&client, endpoint.port, &endpoint.token).await;
    if snapshot.as_ref().and_then(is_busy) != Some(false) {
        return Err("a chat in this workspace is working".to_owned());
    }
    let stopped = pool.stop(&workspace).await;
    drop(pool);
    let _ = app.emit(KEEP_ALIVE_RESYNC_EVENT, ());
    Ok(stopped)
}
