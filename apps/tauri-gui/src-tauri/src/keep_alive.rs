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
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Mutex;

use crate::companion::CompanionManager;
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

/// A background runtime that lived shorter than this when it exited counts as a crash;
/// one that lived longer was healthy and starts the count over.
/// @provenance design A runtime that survives a minute got past its start-up faults.
pub const STABLE_AFTER: Duration = Duration::from_secs(60);
/// First wait before a crashed runtime is started again; doubles per further crash.
/// @provenance design Long enough for a transient fault (port, disk) to clear.
const BACKOFF_BASE: Duration = Duration::from_secs(5);
/// Longest wait between restarts.
/// @provenance design Keeps a flapping runtime from being retried more than every few minutes.
const BACKOFF_MAX: Duration = Duration::from_secs(300);
/// Crashes in a row after which the shell stops trying for that workspace.
/// @provenance design Four tries cover a transient fault; more is a loop.
pub const MAX_CRASHES: u32 = 4;

#[derive(Debug, Clone, Copy)]
struct Crash {
    count: u32,
    retry_at: Instant,
}

/// What to do about a workspace whose background runtime crashed before.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Restart {
    Now,
    /// Backing off: ask again later.
    Wait,
    /// Too many crashes in a row: leave it down and say so.
    GiveUp,
}

/// Consecutive crashes per workspace, with the backoff between restarts.
#[derive(Default)]
pub struct CrashLog {
    entries: HashMap<String, Crash>,
}

impl CrashLog {
    fn note(&mut self, id: &str, now: Instant, reset: bool) {
        let count = if reset {
            1
        } else {
            self.entries.get(id).map_or(0, |crash| crash.count) + 1
        };
        let wait = BACKOFF_BASE
            .saturating_mul(2u32.saturating_pow(count.saturating_sub(1)))
            .min(BACKOFF_MAX);
        self.entries.insert(
            id.to_owned(),
            Crash {
                count,
                retry_at: now + wait,
            },
        );
    }

    /// The runtime exited on its own after `lived`.
    pub fn note_exit(&mut self, id: &str, lived: Duration, now: Instant) {
        self.note(id, now, lived >= STABLE_AFTER);
    }

    /// The runtime could not be started at all.
    pub fn note_start_failure(&mut self, id: &str, now: Instant) {
        self.note(id, now, false);
    }

    pub fn verdict(&self, id: &str, now: Instant) -> Restart {
        match self.entries.get(id) {
            None => Restart::Now,
            Some(crash) if crash.count >= MAX_CRASHES => Restart::GiveUp,
            Some(crash) if now < crash.retry_at => Restart::Wait,
            Some(_) => Restart::Now,
        }
    }

    /// A workspace nobody wants kept any more starts over if it is wanted again.
    pub fn forget_unwanted(&mut self, wanted: &[String]) {
        self.entries.retain(|id, _| wanted.contains(id));
    }

    /// A workspace that crashed before and whose backoff is over: due to be started again.
    pub fn restart_due(&self, id: &str, now: Instant) -> bool {
        match self.entries.get(id) {
            Some(crash) => crash.count < MAX_CRASHES && now >= crash.retry_at,
            None => false,
        }
    }

    /// Wanted workspaces the shell has given up on.
    pub fn given_up(&self, wanted: &[String]) -> Vec<String> {
        wanted
            .iter()
            .filter(|id| matches!(self.entries.get(*id), Some(c) if c.count >= MAX_CRASHES))
            .cloned()
            .collect()
    }
}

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
}

impl Inner {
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
    /// One lock for the whole sync: calls run one after the other, in arrival order, so the last
    /// one asked for is the state that stays.
    inner: Mutex<Inner>,
    /// Foreground chat runtimes being started: until each is installed, the chat space counts as
    /// covered, so a sync in that window does not start a background twin.
    chat_foreground_pending: AtomicUsize,
}

/// Held while a foreground chat runtime is being started; see [`release_chat_space`].
pub struct ChatForegroundClaim(AppHandle);

impl Drop for ChatForegroundClaim {
    fn drop(&mut self) {
        self.0
            .state::<KeepAliveRuntimes>()
            .chat_foreground_pending
            .fetch_sub(1, Ordering::SeqCst);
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

/// Whether the foreground runtime (or a chat runtime about to be it) already serves `target`.
/// One chat runtime serves every chat project: any foreground chat covers the space.
pub fn covered_by_foreground(
    foreground: Option<(&str, &str)>,
    chat_pending: bool,
    surface: &str,
    path: &str,
) -> bool {
    if chat_pending && surface == "chat" {
        return true;
    }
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
async fn drop_stale(inner: &mut Inner, keep: &[String], now: Instant) {
    let drop_ids: Vec<String> = inner
        .running
        .iter_mut()
        .filter_map(|(id, background)| {
            let exited = background.process.try_exit_code().is_some();
            (!keep.contains(id) || exited).then(|| id.clone())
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

/// Stops the background chat-space runtime, if any: the foreground chat runtime takes the
/// workspace over (two runtimes on one workspace would both fire its agents).
///
/// The claim is taken before the lock and held until the foreground runtime is installed.
pub async fn release_chat_space(app: &AppHandle) -> ChatForegroundClaim {
    let runtimes = app.state::<KeepAliveRuntimes>();
    runtimes
        .chat_foreground_pending
        .fetch_add(1, Ordering::SeqCst);
    let claim = ChatForegroundClaim(app.clone());
    let mut inner = runtimes.inner.lock().await;
    if let Some(mut background) = inner.running.remove(CHAT_SPACE_KEY) {
        background.process.stop().await;
    }
    claim
}

/// Looks at the kept runtimes until nothing is wanted; the renderer re-syncs on the event.
async fn watch(app: AppHandle) {
    loop {
        tokio::time::sleep(WATCH_INTERVAL).await;
        let runtimes = app.state::<KeepAliveRuntimes>();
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
    // Everything below runs under the lock, the foreground runtime included: read earlier, a
    // switch made while a previous call was still starting runtimes would be missed and the same
    // workspace would run twice.
    let mut inner = runtimes.inner.lock().await;
    inner.recent_ids = recent_ids;
    inner.renderer_chat = chat.unwrap_or(false);
    sync_locked(&app, &mut inner).await
}

/// A paired phone asked for a runtime (`chat`, or the code runtime of `workspace`): start it
/// beside the foreground one without switching the window. The chat space stays up with the
/// companion (`wants_chat_space`); a code runtime joins the kept set.
pub async fn wake_for_phone(app: &AppHandle, mode: &str, workspace: &str) {
    let runtimes = app.state::<KeepAliveRuntimes>();
    let mut inner = runtimes.inner.lock().await;
    if mode == "code" {
        let slots = crate::runtime_pool::capacity(crate::runtime_pool::physical_memory(), &[]);
        inner.phone_code.wake(workspace, Instant::now(), slots);
    }
    if let Err(error) = sync_locked(app, &mut inner).await {
        eprintln!("[keep-alive] phone wake failed: {error}");
    }
}

/// The companion was switched off: the phone's runtimes go now, not at the renderer's next sync.
pub async fn companion_stopped(app: &AppHandle) {
    let runtimes = app.state::<KeepAliveRuntimes>();
    let mut inner = runtimes.inner.lock().await;
    inner.phone_code.clear();
    if let Err(error) = sync_locked(app, &mut inner).await {
        eprintln!("[keep-alive] sync after the companion stopped failed: {error}");
    }
}

/// One sync pass over `inner`'s last request plus what the companion adds.
async fn sync_locked(app: &AppHandle, inner: &mut Inner) -> Result<KeepAliveOutcome, String> {
    let runtimes = app.state::<KeepAliveRuntimes>();
    let state = app.state::<AppState>();
    let companion_active = app.state::<CompanionManager>().is_active();
    let chat = wants_chat_space(inner.renderer_chat, companion_active);
    let resolved = resolve(
        app,
        inner.recent_ids.clone(),
        inner.phone_code.paths(),
        chat,
    )
    .await?;
    let chat_pending = runtimes.chat_foreground_pending.load(Ordering::SeqCst) > 0;
    let foreground = state
        .runtime
        .lock()
        .await
        .as_ref()
        .map(|owned| (owned.workspace.clone(), owned.surface.clone()));
    let pool = state.pool.lock().await;
    // The foreground runtime and the parked runtimes (code, and the chat one for the chat space)
    // serve their own agents.
    let targets: Vec<Target> = resolved
        .into_iter()
        .filter(|target| !pool.contains(&target.path, target.surface))
        .filter(|target| {
            !covered_by_foreground(
                foreground
                    .as_ref()
                    .map(|(path, surface)| (path.as_str(), surface.as_str())),
                chat_pending,
                target.surface,
                &target.path,
            )
        })
        .collect();
    drop(pool);
    let keys: Vec<String> = targets.iter().map(|target| target.key.clone()).collect();
    let now = Instant::now();
    drop_stale(inner, &keys, now).await;
    inner.crashes.forget_unwanted(&keys);
    for target in &targets {
        if inner.running.contains_key(&target.key)
            || inner.crashes.verdict(&target.key, now) != Restart::Now
        {
            continue;
        }
        match crate::spawn_owned_runtime(app, &target.path, target.surface).await {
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
    }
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
