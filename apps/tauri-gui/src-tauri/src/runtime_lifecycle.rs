//! The owned runtime process: start, attach, stop.

use std::path::PathBuf;
use std::time::Duration;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

use crate::app_state::{run_blocking, AppState, OwnedRuntime};
use crate::grants::{restore_grant, take_grant, GrantPurpose, PathGrant};
use crate::runtime_connection::{RuntimeChannelMessage, RuntimeConnectionInfo};
use crate::settings_secrets::inject_settings_secrets;
use crate::sidecar::{attach::start_runtime, RuntimeProcess, SidecarEnv, SidecarPaths};
use crate::{
    companion, host_time_zone, install_layout, keep_alive, key_seed, recent_workspaces,
    runtime_log, runtime_pool,
};

/// Where the front runtime listens; never exposed to the webview.
struct Coordinates {
    port: u16,
    token: String,
    build_hash: String,
    ownership: &'static str,
}

impl Coordinates {
    fn of(process: &RuntimeProcess) -> Self {
        let payload = process.payload();
        Self {
            port: payload.port,
            token: payload.token.clone(),
            build_hash: payload.build_hash.clone(),
            ownership: process.ownership(),
        }
    }
}

/// Start the bundled runtime if it is not already running, and return its
/// private connection coordinates.
async fn ensure_runtime(
    app: &AppHandle,
    state: &AppState,
    workspace_root: &str,
    surface_mode: &str,
    force_restart: bool,
) -> Result<Coordinates, String> {
    // Before the runtime lock (the keep-alive sync takes its own lock first): the foreground
    // runtime takes over the one a background start or keep-alive had for this target.
    let (_claim, mut background) =
        keep_alive::claim_foreground(app, workspace_root, surface_mode).await;
    let mut guard = state.runtime.lock().await;
    let reuse = guard
        .as_ref()
        .filter(|owned| owned.workspace == workspace_root && owned.surface == surface_mode)
        .map(|owned| Coordinates::of(&owned.process));
    if !force_restart {
        if let Some(coordinates) = reuse {
            if let Some(mut twin) = background {
                twin.stop().await;
            }
            return Ok(coordinates);
        }
    }
    state.connections.disconnect_all().await;
    // Workspace or surface changed (or no runtime yet): a code or chat runtime that is
    // still healthy is parked warm, any other is stopped, before the one for
    // this target is attached or started.
    if let Some(mut previous) = guard.take() {
        let alive = previous.process.try_exit_code().is_none();
        if runtime_pool::should_park(&previous.surface, alive, force_restart) {
            state
                .pool
                .lock()
                .await
                .park(previous.process, previous.workspace, previous.surface);
        } else {
            previous.process.stop().await;
        }
    }
    let parked = if runtime_pool::should_take_parked(surface_mode, force_restart) {
        state
            .pool
            .lock()
            .await
            .take(workspace_root, surface_mode)
            .await
            .or_else(|| background.take())
    } else {
        None
    };
    // Not taken over (a forced restart replaces it): no second runtime for the workspace.
    if let Some(mut unused) = background {
        unused.stop().await;
    }
    let started = match parked {
        Some(process) => Ok(OwnedRuntime {
            process,
            workspace: workspace_root.to_owned(),
            surface: surface_mode.to_owned(),
        }),
        None => spawn_owned_runtime(app, workspace_root, surface_mode).await,
    };
    tauri::async_runtime::spawn(runtime_pool::trim(app.clone()));
    match started {
        Ok(owned) => {
            let coordinates = Coordinates::of(&owned.process);
            state.set_owned_workspace(Some(PathBuf::from(workspace_root)));
            *guard = Some(owned);
            Ok(coordinates)
        }
        Err(error) => {
            state.set_owned_workspace(None);
            Err(error)
        }
    }
}

pub(crate) async fn spawn_owned_runtime(
    app: &AppHandle,
    workspace_root: &str,
    surface_mode: &str,
) -> Result<OwnedRuntime, String> {
    let resource_dir = install_layout::resource_dir(app).map_err(|error| {
        eprintln!("[sidecar] resource directory unavailable: {error}");
        format!("resource directory unavailable: {error}")
    })?;
    let paths =
        SidecarPaths::resolve(&resource_dir, &SidecarEnv::from_process()).map_err(|error| {
            eprintln!("[sidecar] bundle resolve failed: {error}");
            error.to_string()
        })?;
    let process = start_runtime(&paths, std::path::Path::new(workspace_root), surface_mode)
        .await
        .map_err(|error| {
            eprintln!("[sidecar] spawn failed: {error}");
            error.to_string()
        })?;
    seed_provider_keys(app, &process).await;
    Ok(OwnedRuntime {
        process,
        workspace: workspace_root.to_owned(),
        surface: surface_mode.to_owned(),
    })
}

/// Hands a just-started or just-joined runtime its provider keys (`key_seed`); credential
/// reads block, so the fill runs off the async worker.
async fn seed_provider_keys(app: &AppHandle, process: &RuntimeProcess) {
    let payload = process.payload();
    let attached = process.is_attached();
    let fill = |method: &'static str, params| {
        let app = app.clone();
        async move {
            run_blocking(app, move |state| {
                let filled = inject_settings_secrets(method, Some(params), &state.credentials);
                Ok(filled)
            })
            .await
            .ok()
        }
    };
    let seeded = key_seed::seed(payload.port, &payload.token, attached, fill).await;
    if !seeded {
        runtime_log::sidecar_event("provider keys were not handed to the runtime");
    }
}

/// Workspace authorization for `connect_runtime`. The renderer never
/// authorizes a workspace with a path string: authority comes from a one-shot
/// picker grant or the durable native lease (recent-workspaces record), both
/// resolved inside Rust. Only two non-native paths survive — the owned-runtime
/// reuse (empty root, same surface) and a backend-relayed chat-project root
/// (the chat project catalog is runtime-owned data; a runtime-issued chat
/// lease is the tracked residual).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn connect_runtime(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_root: Option<String>,
    workspace_grant_id: Option<String>,
    workspace_lease_id: Option<String>,
    surface_mode: String,
    ui_locale: Option<String>,
    time_zone: Option<String>,
    channel: Channel<RuntimeChannelMessage>,
) -> Result<RuntimeConnectionInfo, String> {
    // The upgrade request below carries the zone, so it is known before the socket opens.
    if let Some(zone) = time_zone.as_deref() {
        host_time_zone::remember(zone);
    }
    let mut taken_grant: Option<(String, PathGrant)> = None;
    let workspace_root = match (workspace_grant_id.as_deref(), workspace_lease_id.as_deref()) {
        (Some(grant_id), _) => {
            let grant = take_grant(&state, grant_id, GrantPurpose::Workspace, true)?;
            let resolved = recent_workspaces::canonical_path(&grant.path)
                .map_err(|error| format!("selected path is unavailable: {error}"))?
                .to_string_lossy()
                .into_owned();
            taken_grant = Some((grant_id.to_owned(), grant));
            resolved
        }
        (None, Some(lease_id)) => {
            let _guard = state
                .recent_workspaces
                .lock()
                .map_err(|_| "recent workspace store is unavailable".to_owned())?;
            let data_root = recent_workspaces::mokun_data_root()?;
            recent_workspaces::find(&data_root, lease_id)?.display_path
        }
        (None, None) => {
            let requested = workspace_root.unwrap_or_default();
            if requested.is_empty() {
                let owned = state
                    .runtime
                    .lock()
                    .await
                    .as_ref()
                    .filter(|runtime| runtime.surface == surface_mode)
                    .map(|runtime| runtime.workspace.clone());
                match owned {
                    Some(workspace) => workspace,
                    // One chat runtime serves every chat project: it runs in
                    // the shared Chat Workspace and switches projects by IPC
                    // (`openChatProject`), never by a respawn.
                    None if surface_mode == "chat" => {
                        let data_root = recent_workspaces::mokun_data_root()?;
                        recent_workspaces::ensure_chat_workspace(&data_root)?
                            .to_string_lossy()
                            .into_owned()
                    }
                    None => String::new(),
                }
            } else if surface_mode == "chat" {
                requested
            } else {
                return Err("workspace authorization requires a native grant or lease".to_owned());
            }
        }
    };
    // The one-shot grant is spent only by a connection that succeeds: a failed
    // spawn or health check leaves it for the retry.
    let result = attach_owned_runtime(
        &app,
        &state,
        &workspace_root,
        &surface_mode,
        ui_locale,
        channel,
    )
    .await;
    if result.is_err() {
        if let Some((grant_id, grant)) = taken_grant {
            restore_grant(&state, &grant_id, grant);
        }
    }
    result
}

async fn attach_owned_runtime(
    app: &AppHandle,
    state: &AppState,
    workspace_root: &str,
    surface_mode: &str,
    ui_locale: Option<String>,
    channel: Channel<RuntimeChannelMessage>,
) -> Result<RuntimeConnectionInfo, String> {
    let mut coordinates = ensure_runtime(app, state, workspace_root, surface_mode, false).await?;
    if let Err(error) = state
        .connections
        .health(coordinates.port, &coordinates.token)
        .await
    {
        eprintln!(
            "[sidecar] health failed on 127.0.0.1:{}; restarting the runtime: {error}",
            coordinates.port
        );
        runtime_log::sidecar_event(&format!(
            "health failed on 127.0.0.1:{}; restarting the runtime: {error}",
            coordinates.port
        ));
        coordinates = ensure_runtime(app, state, workspace_root, surface_mode, true).await?;
        state
            .connections
            .health(coordinates.port, &coordinates.token)
            .await
            .map_err(|retry_error| format!("runtime health failed after restart: {retry_error}"))?;
    }
    let Coordinates {
        port,
        token,
        build_hash,
        ownership,
    } = coordinates;
    state
        .connections
        .connect(
            port,
            token,
            build_hash,
            ownership,
            ui_locale,
            move |message| channel.send(message).is_ok(),
        )
        .await
        .map_err(|error| {
            eprintln!("[sidecar] websocket attach failed on 127.0.0.1:{port}: {error}");
            error.to_string()
        })
}

/// `stop_runtime`'s refusal; the web side decides by this prefix.
const RUNTIME_WORKING: &str = "runtime_working: the runtime still holds work";

/// Stop the front runtime. Only processes this shell started are stopped, and
/// not while one holds work (`RUNTIME_WORKING`, nothing changes then); an
/// attached runtime only loses this shell's socket (`RuntimeProcess::stop`).
#[tauri::command]
pub(crate) async fn stop_runtime(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<(), String> {
    if let Some(owned) = state.runtime.lock().await.as_mut() {
        if owned.process.stop_would_lose_work().await {
            return Err(RUNTIME_WORKING.to_owned());
        }
    }
    let _ = state.connections.disconnect(&connection_id).await;
    state.stop_owned_runtime().await;
    Ok(())
}

/// Bound on the exit-time stop: a runtime still spawning holds the owner lock
/// for up to the ready-line timeout, and the app must not hang on quit. The
/// child's drop and the platform process guard cover what this misses.
const EXIT_STOP_TIMEOUT: Duration = Duration::from_secs(5);

/// Tauri may `process::exit` without dropping managed state, so the owned
/// runtime and the companion listener are stopped explicitly on `Exit`.
pub(crate) fn stop_owned_processes_on_exit(app: &AppHandle) {
    tauri::async_runtime::block_on(async {
        // Side by side: one slow runtime must not leave the others un-offered.
        let _ = tokio::time::timeout(EXIT_STOP_TIMEOUT, async {
            let state = app.state::<AppState>();
            let companion = app.state::<companion::CompanionManager>();
            let keep_alive = app.state::<keep_alive::KeepAliveRuntimes>();
            tokio::join!(
                state.stop_owned_runtime(),
                async { state.pool.lock().await.stop_all().await },
                companion.stop(),
                keep_alive.stop_all(),
            );
        })
        .await;
    });
}
