//! Code runtimes kept alive in the background so the scheduled and
//! folder-triggered agents of a recent code project fire while Mokun runs
//! minimised. The renderer names recent-workspace ids (the runtime told it which
//! of them have such agents); the shell resolves each against its own recents
//! store, so a path string from the renderer never starts a process. Which
//! workspaces are kept (the selection and its slot limit) and which agents run,
//! and when, is the runtime's; this module owns lifecycle only: it starts and
//! stops exactly what it is told, backs a crashing runtime off and tells the
//! renderer when a kept runtime is due again.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Mutex;

use crate::companion::CompanionManager;
pub use crate::crash_log::{CrashLog, Restart, MAX_CRASHES, STABLE_AFTER};
use crate::keep_alive_handover::{ForegroundClaims, Starting};
use crate::sidecar::RuntimeProcess;
use crate::{recent_workspaces, AppState};

/// Key of the background chat-space runtime: the Chat Workspace's own scheduled
/// agents keep firing while a code project holds the foreground runtime.
pub const CHAT_SPACE_KEY: &str = "chat-space";

/// Event the renderer re-syncs on: a kept runtime exited or its backoff is over.
pub const KEEP_ALIVE_RESYNC_EVENT: &str = "keep-alive-resync";

/// How often the watcher looks at the kept runtimes.
/// @provenance design A crashed runtime is noticed within seconds; the probe is a `try_wait`.
const WATCH_INTERVAL: Duration = Duration::from_secs(5);

struct Background {
    process: RuntimeProcess,
    started: Instant,
    /// The workspace it serves and the surface it runs for.
    path: String,
    surface: &'static str,
}

#[derive(Default)]
struct Inner {
    /// Recent-workspace id (or [`CHAT_SPACE_KEY`]) -> its background runtime.
    running: HashMap<String, Background>,
    crashes: CrashLog,
    /// The ids of the last sync: what the watcher keeps an eye on.
    wanted: Vec<String>,
    watching: bool,
    /// What the renderer asked for last: a wake re-runs the sync with it.
    recent_ids: Vec<String>,
    renderer_chat: bool,
    phone_code: crate::phone_keep::PhoneKept,
    /// The background start under way, if any.
    starting: Option<Starting>,
}

impl Inner {
    /// The live background runtime that serves this foreground target, taken out of the set.
    fn take(&mut self, path: &str, surface: &str) -> Option<RuntimeProcess> {
        let key = self.running.iter_mut().find_map(|(key, background)| {
            (covered_by_foreground(Some((path, surface)), background.surface, &background.path)
                && background.process.try_exit_code().is_none())
            .then(|| key.clone())
        })?;
        self.running
            .remove(&key)
            .map(|background| background.process)
    }

    /// A wanted runtime exited on its own, or one that crashed earlier is due to start again.
    fn resync_due(&mut self, now: Instant) -> bool {
        if self.phone_code.expire(now) {
            return true;
        }
        let exited = self
            .running
            .values_mut()
            .any(|background| background.process.try_exit_code().is_some());
        exited
            || self
                .wanted
                .iter()
                .any(|id| !self.running.contains_key(id) && self.crashes.restart_due(id, now))
    }
}

#[derive(Default)]
pub struct KeepAliveRuntimes {
    /// Held over a whole sync: syncs run one after the other, in arrival order, so the last
    /// one asked for is the state that stays.
    syncing: Mutex<()>,
    /// Held briefly, never across a runtime start.
    inner: Mutex<Inner>,
    claims: ForegroundClaims,
}

/// Held while a foreground runtime is being started or attached; see [`claim_foreground`].
pub struct ForegroundClaim {
    app: AppHandle,
    path: String,
    surface: String,
}

impl Drop for ForegroundClaim {
    fn drop(&mut self) {
        self.app
            .state::<KeepAliveRuntimes>()
            .claims
            .remove(&self.path, &self.surface);
    }
}

/// Whether two workspace paths name the same folder: separators and trailing slashes aside, and
/// case too for a Windows path (drive letter or UNC).
pub fn same_path(first: &str, second: &str) -> bool {
    fn normal(path: &str) -> String {
        let slashed = path.replace('\\', "/");
        let trimmed = if slashed.len() > 1 {
            slashed.trim_end_matches('/')
        } else {
            slashed.as_str()
        };
        let drive =
            path.as_bytes().get(1) == Some(&b':') && path.as_bytes()[0].is_ascii_alphabetic();
        if drive || path.starts_with("\\\\") {
            trimmed.to_lowercase()
        } else {
            trimmed.to_owned()
        }
    }
    normal(first) == normal(second)
}

/// Whether the foreground runtime (path, surface) already serves `target`.
/// One chat runtime serves every chat project: any foreground chat covers the space.
pub fn covered_by_foreground(foreground: Option<(&str, &str)>, surface: &str, path: &str) -> bool {
    foreground.is_some_and(|(foreground_path, foreground_surface)| {
        foreground_surface == surface && (surface == "chat" || same_path(foreground_path, path))
    })
}

impl KeepAliveRuntimes {
    /// Where the background code runtimes listen: the Code sidebar asks them for their chats' activity.
    pub async fn code_endpoints(&self) -> Vec<crate::runtime_pool::Endpoint> {
        let inner = self.inner.lock().await;
        inner
            .running
            .values()
            .filter(|background| background.surface == "code")
            .map(|background| crate::runtime_pool::Endpoint {
                workspace: background.path.clone(),
                port: background.process.payload().port,
                token: background.process.payload().token.clone(),
            })
            .collect()
    }

    pub async fn stop_all(&self) {
        // Behind a sync under way, so what it starts is stopped too.
        let _syncing = self.syncing.lock().await;
        let mut inner = self.inner.lock().await;
        inner.wanted.clear();
        for (_, mut background) in inner.running.drain() {
            background.process.stop().await;
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KeepAliveOutcome {
    /// Ids with a background runtime now.
    pub running: Vec<String>,
    /// Ids whose runtime kept crashing: the shell gave up on them.
    pub failed: Vec<String>,
}

/// One runtime to keep: its key, the workspace it serves and the surface it runs for.
struct Target {
    key: String,
    path: String,
    surface: &'static str,
}

/// Key of a code runtime a phone woke for `path`; such a workspace need not be a recent one.
fn phone_code_key(path: &str) -> String {
    format!("phone-code:{path}")
}

/// The chat space is wanted when the renderer asks for it or a companion is paired through: the
/// phone's chats run in the chat runtime, so it stays up while the companion does.
pub fn wants_chat_space(renderer_chat: bool, companion_active: bool) -> bool {
    renderer_chat || companion_active
}

/// Recent workspaces by id, in the order asked, then the phone-woken code workspaces, then the
/// chat space when asked for. The store is read once: a read that fails is an error (nothing
/// changes), never "these workspaces are gone".
async fn resolve(
    app: &AppHandle,
    ids: Vec<String>,
    phone_code: Vec<String>,
    chat: bool,
) -> Result<Vec<Target>, String> {
    crate::run_blocking(app.clone(), move |state| {
        let _guard = state
            .recent_workspaces
            .lock()
            .map_err(|_| "recent workspace store is unavailable".to_owned())?;
        let data_root = recent_workspaces::mokun_data_root()?;
        let entries = recent_workspaces::list(&data_root)?;
        let mut targets: Vec<Target> = ids
            .into_iter()
            .filter_map(|id| {
                entries
                    .iter()
                    .find(|entry| entry.id == id)
                    .map(|entry| Target {
                        key: id,
                        path: entry.display_path.clone(),
                        surface: "code",
                    })
            })
            .collect();
        targets.extend(phone_code.into_iter().map(|path| Target {
            key: phone_code_key(&path),
            path,
            surface: "code",
        }));
        if chat {
            targets.push(Target {
                key: CHAT_SPACE_KEY.to_owned(),
                path: recent_workspaces::ensure_chat_workspace(&data_root)?
                    .to_string_lossy()
                    .into_owned(),
                surface: "chat",
            });
        }
        Ok(targets)
    })
    .await
}

/// Stops the runtimes that are no longer told to run, and the ones that exited (a crash is noted).
/// A live one the foreground has claimed is left for it to take over.
async fn drop_stale(inner: &mut Inner, claims: &ForegroundClaims, keep: &[String], now: Instant) {
    let drop_ids: Vec<String> = inner
        .running
        .iter_mut()
        .filter_map(|(id, background)| {
            let exited = background.process.try_exit_code().is_some();
            let unwanted =
                !keep.contains(id) && !claims.covers(&background.path, background.surface);
            (unwanted || exited).then(|| id.clone())
        })
        .collect();
    for id in drop_ids {
        let Some(mut background) = inner.running.remove(&id) else {
            continue;
        };
        let exited = background.process.try_exit_code().is_some();
        background.process.stop().await;
        if exited {
            inner
                .crashes
                .note_exit(&id, background.started.elapsed(), now);
        }
    }
}

/// Claims `path` on `surface` for the foreground and hands over the background runtime that
/// serves it, if one is up or starting: it keeps running, mid-run or not, as the one in front.
///
/// The claim is taken before any lock and held until the foreground runtime is installed.
pub async fn claim_foreground(
    app: &AppHandle,
    path: &str,
    surface: &str,
) -> (ForegroundClaim, Option<RuntimeProcess>) {
    let runtimes = app.state::<KeepAliveRuntimes>();
    runtimes.claims.add(path, surface);
    let claim = ForegroundClaim {
        app: app.clone(),
        path: path.to_owned(),
        surface: surface.to_owned(),
    };
    let starting = runtimes
        .inner
        .lock()
        .await
        .starting
        .as_ref()
        .and_then(|starting| starting.awaited_by(path, surface));
    if let Some(installed) = starting {
        let _installed = installed.lock().await;
    }
    let taken = runtimes.inner.lock().await.take(path, surface);
    (claim, taken)
}

/// Looks at the kept runtimes until nothing is wanted; the renderer re-syncs on the event.
async fn watch(app: AppHandle) {
    loop {
        tokio::time::sleep(WATCH_INTERVAL).await;
        let runtimes = app.state::<KeepAliveRuntimes>();
        // A sync under way is about to change what is running.
        if runtimes.syncing.try_lock().is_err() {
            continue;
        }
        let mut inner = runtimes.inner.lock().await;
        if inner.wanted.is_empty() {
            inner.watching = false;
            return;
        }
        if inner.resync_due(Instant::now()) {
            let _ = app.emit(KEEP_ALIVE_RESYNC_EVENT, ());
        }
    }
}

/// Bring the background runtimes in line with what the runtime planned: `recent_ids` (recent
/// workspaces, the order is the runtime's) and, with `chat`, the chat space.
#[tauri::command]
pub async fn set_keep_alive_workspaces(
    app: AppHandle,
    runtimes: State<'_, KeepAliveRuntimes>,
    recent_ids: Vec<String>,
    chat: Option<bool>,
) -> Result<KeepAliveOutcome, String> {
    let _syncing = runtimes.syncing.lock().await;
    {
        let mut inner = runtimes.inner.lock().await;
        inner.recent_ids = recent_ids;
        inner.renderer_chat = chat.unwrap_or(false);
    }
    sync_pass(&app).await
}

/// A paired phone asked for a runtime (`chat`, or the code runtime of `workspace`): start it
/// beside the foreground one without switching the window. The chat space stays up with the
/// companion (`wants_chat_space`); a code runtime joins the kept set.
pub async fn wake_for_phone(app: &AppHandle, mode: &str, workspace: &str) {
    let runtimes = app.state::<KeepAliveRuntimes>();
    let _syncing = runtimes.syncing.lock().await;
    if mode == "code" {
        let slots = crate::runtime_pool::capacity(crate::runtime_pool::physical_memory(), &[]);
        let mut inner = runtimes.inner.lock().await;
        inner.phone_code.wake(workspace, Instant::now(), slots);
    }
    if let Err(error) = sync_pass(app).await {
        eprintln!("[keep-alive] phone wake failed: {error}");
    }
}

/// The companion was switched off: the phone's runtimes go now, not at the renderer's next sync.
pub async fn companion_stopped(app: &AppHandle) {
    let runtimes = app.state::<KeepAliveRuntimes>();
    let _syncing = runtimes.syncing.lock().await;
    runtimes.inner.lock().await.phone_code.clear();
    if let Err(error) = sync_pass(app).await {
        eprintln!("[keep-alive] sync after the companion stopped failed: {error}");
    }
}

/// Whether the foreground runtime (in front or on its way) or a parked one serves `target`:
/// those run the workspace's agents themselves.
async fn served_elsewhere(app: &AppHandle, target: &Target) -> bool {
    if app
        .state::<KeepAliveRuntimes>()
        .claims
        .covers(&target.path, target.surface)
    {
        return true;
    }
    let state = app.state::<AppState>();
    let foreground = state
        .runtime
        .lock()
        .await
        .as_ref()
        .map(|owned| (owned.workspace.clone(), owned.surface.clone()));
    let foreground = foreground
        .as_ref()
        .map(|(path, surface)| (path.as_str(), surface.as_str()));
    if covered_by_foreground(foreground, target.surface, &target.path) {
        return true;
    }
    let pool = state.pool.lock().await;
    pool.contains(&target.path, target.surface)
}

/// Starts one wanted runtime unless something serves it already. `inner` is free while it boots;
/// a foreground start of the same workspace waits for it and takes it over.
async fn start_wanted(app: &AppHandle, target: &Target, now: Instant) {
    let runtimes = app.state::<KeepAliveRuntimes>();
    let installed = {
        let mut inner = runtimes.inner.lock().await;
        if inner.running.contains_key(&target.key)
            || inner.crashes.verdict(&target.key, now) != Restart::Now
            || served_elsewhere(app, target).await
        {
            return;
        }
        let (starting, installed) = Starting::begin(&target.path, target.surface);
        inner.starting = Some(starting);
        installed
    };
    let started = crate::spawn_owned_runtime(app, &target.path, target.surface).await;
    let mut inner = runtimes.inner.lock().await;
    inner.starting = None;
    match started {
        Ok(owned) => {
            inner.running.insert(
                target.key.clone(),
                Background {
                    process: owned.process,
                    started: Instant::now(),
                    path: target.path.clone(),
                    surface: target.surface,
                },
            );
        }
        Err(error) => {
            eprintln!(
                "[keep-alive] cannot start the runtime for {}: {error}",
                target.path
            );
            inner
                .crashes
                .note_start_failure(&target.key, Instant::now());
        }
    }
    drop(inner);
    drop(installed);
}

/// One sync pass over the last request plus what the companion adds. The caller holds `syncing`.
async fn sync_pass(app: &AppHandle) -> Result<KeepAliveOutcome, String> {
    let runtimes = app.state::<KeepAliveRuntimes>();
    let companion_active = app.state::<CompanionManager>().is_active();
    let (renderer_chat, recent_ids, phone_paths) = {
        let inner = runtimes.inner.lock().await;
        (
            inner.renderer_chat,
            inner.recent_ids.clone(),
            inner.phone_code.paths(),
        )
    };
    let chat = wants_chat_space(renderer_chat, companion_active);
    let resolved = resolve(app, recent_ids, phone_paths, chat).await?;
    let now = Instant::now();
    let mut targets = Vec::new();
    let mut inner = runtimes.inner.lock().await;
    for target in resolved {
        if !served_elsewhere(app, &target).await {
            targets.push(target);
        }
    }
    let keys: Vec<String> = targets.iter().map(|target| target.key.clone()).collect();
    drop_stale(&mut inner, &runtimes.claims, &keys, now).await;
    inner.crashes.forget_unwanted(&keys);
    drop(inner);
    for target in &targets {
        start_wanted(app, target, now).await;
    }
    let mut inner = runtimes.inner.lock().await;
    inner.wanted = keys.clone();
    if !inner.wanted.is_empty() && !inner.watching {
        inner.watching = true;
        tauri::async_runtime::spawn(watch(app.clone()));
    }
    Ok(KeepAliveOutcome {
        running: keys
            .iter()
            .filter(|id| inner.running.contains_key(*id))
            .cloned()
            .collect(),
        failed: inner.crashes.given_up(&keys),
    })
}

/// Methods the webview may send to the background chat-space runtime: its status, the pause
/// switch, starting an agent, and reading the agents of a chat project (a link to a chat-space
/// agent is resolved there while a code project is in front).
const TRAY_METHODS: [&str; 4] = [
    "getAgentsStatus",
    "setAgentsPaused",
    "runAgent",
    "listAgents",
];

pub fn tray_method_allowed(method: &str) -> bool {
    TRAY_METHODS.contains(&method)
}

/// One request to the background chat-space runtime in the UI's language. `Ok(None)`: none runs or
/// it does not answer; `Err`: it answered with an error envelope.
async fn call_background_chat(
    runtimes: &KeepAliveRuntimes,
    method: &str,
    params: Option<serde_json::Value>,
    ui_locale: Option<&str>,
) -> Result<Option<serde_json::Value>, String> {
    let (port, token) = {
        let inner = runtimes.inner.lock().await;
        let Some(background) = inner.running.get(CHAT_SPACE_KEY) else {
            return Ok(None);
        };
        let payload = background.process.payload();
        (payload.port, payload.token.clone())
    };
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|error| error.to_string())?;
    let post = crate::runtime_connection::with_client_headers(
        client
            .post(format!("http://127.0.0.1:{port}/api/action"))
            .header("X-Mokun-Token", token),
        ui_locale,
    );
    let mut request = serde_json::json!({ "id": "tray-status", "method": method });
    if let Some(params) = params {
        request["params"] = params;
    }
    let Ok(response) = post.json(&request).send().await else {
        return Ok(None);
    };
    let Ok(envelope) = response.json::<serde_json::Value>().await else {
        return Ok(None);
    };
    if let Some(message) = envelope
        .get("error")
        .and_then(|error| error.get("message"))
        .and_then(|message| message.as_str())
    {
        return Err(message.to_owned());
    }
    Ok(envelope.get("result").cloned())
}

/// The agents status of the background chat-space runtime (`getAgentsStatus`), or null when none
/// runs or it does not answer: the tray lists its waiting runs while a code project is open.
#[tauri::command]
pub async fn background_chat_status(
    runtimes: State<'_, KeepAliveRuntimes>,
    ui_locale: Option<String>,
) -> Result<Option<serde_json::Value>, String> {
    Ok(
        call_background_chat(&runtimes, "getAgentsStatus", None, ui_locale.as_deref())
            .await
            .unwrap_or(None),
    )
}

/// A tray action for a row that came from the background chat-space runtime (run an agent, pause or
/// resume all): it goes to that runtime, not the one in front. Errors when none runs.
#[tauri::command]
pub async fn background_chat_action(
    runtimes: State<'_, KeepAliveRuntimes>,
    method: String,
    params: Option<serde_json::Value>,
    ui_locale: Option<String>,
) -> Result<serde_json::Value, String> {
    if !tray_method_allowed(&method) {
        return Err(format!("method not available to the tray: {method}"));
    }
    call_background_chat(&runtimes, &method, params, ui_locale.as_deref())
        .await?
        .ok_or_else(|| "the background chat runtime is not running".to_owned())
}
