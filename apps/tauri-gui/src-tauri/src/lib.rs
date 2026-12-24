//! Mokun Tauri desktop shell.
//!
//! Thin native layer only: sidecar process lifecycle, authenticated HTTP/WS
//! transport, OS credential storage, and scoped artifact preview resources.
//! Agent, tool, memory, session, and presentation policy all stay in
//! `packages/runtime` — this crate never re-implements them.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex as StdMutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::Mutex;

pub mod app_update;
pub mod artifact_export;
pub mod artifact_preview;
mod audio_input;
mod browser_pane_files;
mod chat_attachments;
mod chat_projects;
pub mod companion;
mod companion_admin;
mod companion_answer;
mod companion_wake;
mod crash_log;
pub mod credentials;
pub mod credentials_local;
pub mod deep_link;
mod design_handoff;
pub mod design_preview;
mod design_sources;
pub mod desktop;
pub mod diagnostics_export;
mod file_open;
pub mod host_time_zone;
mod import_assistants;
mod indexed_roots;
mod install_layout;
pub mod keep_alive;
mod keep_alive_handover;
pub mod key_seed;
mod launch_flags;
pub mod mcp_app_view;
mod mcp_bundle;
pub mod media_permission;
pub mod media_stream;
mod model_folders;
mod open_source_licenses;
pub mod pdf_export;
mod phone_keep;
pub mod process;
#[cfg(unix)]
mod process_linux;
#[cfg(windows)]
mod process_windows;
mod project_addressing;
pub mod ready_line;
pub mod recent_workspaces;
mod renderer_paths;
pub mod runtime_connection;
pub mod runtime_log;
pub mod runtime_pool;
mod runtime_stderr;
mod save_binary;
mod setup_share;
pub mod sidecar;
pub mod speech_bridge;
pub mod startup_warm;
pub mod terminal_runtimes;
pub mod tray;
pub mod window_menu;

#[cfg(test)]
mod app_state_test;
#[cfg(test)]
mod app_update_test;
#[cfg(test)]
mod artifact_export_test;
#[cfg(test)]
mod artifact_preview_test;
#[cfg(test)]
mod audio_input_test;
#[cfg(test)]
mod browser_pane_files_test;
#[cfg(test)]
mod chat_attachments_test;
#[cfg(test)]
mod chat_projects_test;
#[cfg(test)]
mod command_permissions_test;
#[cfg(test)]
mod companion_test;
#[cfg(test)]
mod companion_wake_test;
#[cfg(test)]
mod credentials_test;
#[cfg(test)]
mod deep_link_test;
#[cfg(test)]
mod design_handoff_test;
#[cfg(test)]
mod design_preview_test;
#[cfg(test)]
mod design_sources_test;
#[cfg(test)]
mod desktop_test;
#[cfg(test)]
mod external_url_test;
#[cfg(test)]
mod file_open_test;
#[cfg(test)]
mod host_time_zone_test;
#[cfg(test)]
mod import_assistants_test;
#[cfg(test)]
mod indexed_roots_test;
#[cfg(test)]
mod install_layout_test;
#[cfg(test)]
mod keep_alive_handover_test;
#[cfg(test)]
mod keep_alive_test;
#[cfg(test)]
mod key_seed_test;
#[cfg(test)]
mod launch_flags_test;
#[cfg(test)]
mod mcp_app_view_test;
#[cfg(test)]
mod media_permission_test;
#[cfg(test)]
mod media_stream_test;
#[cfg(test)]
mod model_folders_test;
#[cfg(test)]
mod open_source_licenses_test;
#[cfg(test)]
mod phone_keep_test;
#[cfg(test)]
mod project_addressing_test;
#[cfg(test)]
mod ready_line_test;
#[cfg(test)]
mod renderer_paths_test;
#[cfg(test)]
mod runtime_connection_test;
#[cfg(test)]
mod runtime_log_test;
#[cfg(test)]
mod runtime_pool_test;
#[cfg(test)]
mod runtime_stderr_test;
#[cfg(test)]
mod save_binary_test;
#[cfg(test)]
mod settings_secret_injection_test;
#[cfg(test)]
mod sidecar_test;
#[cfg(test)]
mod speech_bridge_test;
#[cfg(test)]
mod startup_warm_test;
#[cfg(test)]
mod terminal_runtimes_test;
#[cfg(test)]
mod window_menu_test;

use artifact_preview::{PreviewHandle, PreviewRegistry};
use credentials::CredentialStore;
use runtime_connection::{
    ConnectionManager, IpcRequest, IpcResponse, RuntimeChannelMessage, RuntimeConnectionInfo,
};
use sidecar::{spawn_runtime, RuntimeProcess, SidecarEnv, SidecarPaths};

pub(crate) struct OwnedRuntime {
    pub(crate) process: RuntimeProcess,
    /// Workspace the owned runtime was started for; a different request
    /// restarts it so switching folders takes effect.
    workspace: String,
    /// Runtime surface (code/chat) the owned runtime was started for; a
    /// different request restarts it so switching surfaces takes effect.
    surface: String,
}

pub struct AppState {
    connections: ConnectionManager,
    previews: PreviewRegistry,
    credentials: CredentialStore,
    runtime: Mutex<Option<OwnedRuntime>>,
    /// Code runtimes of other workspaces, kept warm (`runtime_pool.rs`). Lock order: `runtime`
    /// before `pool`, never the reverse.
    pool: Mutex<runtime_pool::RuntimePool>,
    /// Workspace of the owned runtime, readable without `runtime`'s lock
    /// (held for the whole spawn) so path checks never drop the root.
    owned_workspace: StdMutex<Option<PathBuf>>,
    grants: StdMutex<HashMap<String, PathGrant>>,
    /// Working folders the user picked through the native dialog this app
    /// session. Citations into these folders may be opened (folder cowork);
    /// the renderer never adds to this set.
    granted_folders: StdMutex<Vec<PathBuf>>,
    recent_workspaces: StdMutex<()>,
    /// Export paths the user picked for the running import flow (`import_assistants.rs`);
    /// the renderer never names or reads them.
    import_paths: StdMutex<Vec<PathBuf>>,
    /// What the user last dropped on the main window, until an import drop zone reads it.
    import_drop: StdMutex<Vec<PathBuf>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            connections: ConnectionManager::new(),
            previews: PreviewRegistry::new(),
            credentials: CredentialStore::new(),
            runtime: Mutex::new(None),
            pool: Mutex::new(runtime_pool::RuntimePool::default()),
            owned_workspace: StdMutex::new(None),
            grants: StdMutex::new(HashMap::new()),
            granted_folders: StdMutex::new(Vec::new()),
            recent_workspaces: StdMutex::new(()),
            import_paths: StdMutex::new(Vec::new()),
            import_drop: StdMutex::new(Vec::new()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientCapabilities {
    pub platform: String,
    pub chat_streaming: bool,
    pub sessions_projects: bool,
    pub inspector_canvas: bool,
    pub workspace_editor: bool,
    pub mcp_skills_memory_settings: bool,
    pub read_aloud: bool,
    pub file_dialogs: bool,
    pub sidecar_runtime: bool,
    pub auto_update: bool,
    /// This build pins the sandbox floor (TSEC-3 non-downgradable require).
    pub os_shell_sandbox_required: bool,
    /// User home directory for `~` path abbreviation in the UI (Swift friendlyPath).
    pub home_dir: String,
    /// The main window shows a Mica backdrop the shell's ground lets through.
    pub translucent_ground: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectedPathGrant {
    pub grant_id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recent_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_path: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum GrantPurpose {
    Open,
    Workspace,
    ProjectDocument,
    ProjectReadOnlyPath,
    /// Design tab: a design system to import (folder, `.zip` or Markdown file),
    /// consumed by `import_design_system_from_grant`.
    DesignSystem,
    WorkingFolder,
    /// Design system setup source: a folder (directory grant), a Figma `.fig`,
    /// a PowerPoint template or an asset file (file grants), consumed together by
    /// `prepare_design_system_setup_from_grants`.
    DesignSource,
    /// Chat composer attachment (picker or OS drop), consumed by
    /// `chat_attachments::attach_chat_file_from_grant`.
    ChatAttachment,
    /// Settings › chat folder: only the display path is used (the folder is a plain
    /// setting the runtime reads), so nothing consumes this grant.
    ChatFolder,
    /// Settings › Providers › Mokun: a folder with local models, consumed by
    /// `model_folders::use_model_folder_from_grant`.
    ModelsFolder,
    /// Settings › Providers › Mokun: the user's own `llama-server`, a plain setting like `ChatFolder`.
    EngineFile,
}

#[derive(Debug)]
struct PathGrant {
    path: PathBuf,
    purpose: GrantPurpose,
    directory: bool,
    created_at: Instant,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePickerOptions {
    pub title: Option<String>,
    pub extensions: Option<Vec<String>>,
    /// Select a directory (workspace root) instead of a file.
    pub directory: Option<bool>,
    pub purpose: Option<GrantPurpose>,
}

const GRANT_TTL: Duration = Duration::from_secs(5 * 60);
/// A design-system setup form is filled slowly (company blurb, repos, files):
/// its picks stay valid until Continue, bounded at half an hour.
const DESIGN_SOURCE_GRANT_TTL: Duration = Duration::from_secs(30 * 60);

/// How long a picker grant stays consumable (and is kept by pruning).
pub(crate) fn grant_ttl(purpose: GrantPurpose) -> Duration {
    match purpose {
        GrantPurpose::DesignSource => DESIGN_SOURCE_GRANT_TTL,
        _ => GRANT_TTL,
    }
}

/// Remove a one-shot grant and check it is valid for `purpose`. The returned
/// grant can be put back with [`restore_grant`] if the work it authorized
/// failed before doing anything.
fn take_grant(
    state: &AppState,
    grant_id: &str,
    purpose: GrantPurpose,
    directory: bool,
) -> Result<PathGrant, String> {
    let grant = state
        .grants
        .lock()
        .expect("grants lock")
        .remove(grant_id)
        .ok_or_else(|| "unknown, expired, or already consumed path grant".to_owned())?;
    if grant.created_at.elapsed() > grant_ttl(grant.purpose)
        || grant.purpose != purpose
        || grant.directory != directory
    {
        return Err("path grant is expired or not valid for this operation".to_owned());
    }
    Ok(grant)
}

fn restore_grant(state: &AppState, grant_id: &str, grant: PathGrant) {
    state
        .grants
        .lock()
        .expect("grants lock")
        .insert(grant_id.to_owned(), grant);
}

fn consume_grant(
    state: &AppState,
    grant_id: &str,
    purpose: GrantPurpose,
    directory: bool,
) -> Result<PathBuf, String> {
    let grant = take_grant(state, grant_id, purpose, directory)?;
    recent_workspaces::canonical_path(&grant.path)
        .map_err(|error| format!("selected path is unavailable: {error}"))
}

fn issue_workspace_grant(
    state: &AppState,
    path: PathBuf,
    recent: Option<&recent_workspaces::RecentWorkspace>,
) -> SelectedPathGrant {
    let grant_id = uuid::Uuid::new_v4().to_string();
    let name = recent.map(|entry| entry.name.clone()).unwrap_or_else(|| {
        path.file_name()
            .map(|value| value.to_string_lossy().into_owned())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| path.to_string_lossy().into_owned())
    });
    state.grants.lock().expect("grants lock").insert(
        grant_id.clone(),
        PathGrant {
            path: path.clone(),
            purpose: GrantPurpose::Workspace,
            directory: true,
            created_at: Instant::now(),
        },
    );
    SelectedPathGrant {
        grant_id,
        name,
        recent_id: recent.map(|entry| entry.id.clone()),
        display_path: Some(path.to_string_lossy().into_owned()),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialStatus {
    pub key: String,
    pub present: bool,
    pub persistent: bool,
}

/// Platform identity for the capability plane.
fn platform_id() -> String {
    match std::env::consts::OS {
        "macos" => "macos",
        "windows" => "windows",
        other => other,
    }
    .to_owned()
}

/// Start the bundled runtime if it is not already running, and return its
/// private connection coordinates (never exposed to the webview).
async fn ensure_runtime(
    app: &AppHandle,
    state: &AppState,
    workspace_root: &str,
    surface_mode: &str,
    force_restart: bool,
) -> Result<(u16, String, String), String> {
    // Before the runtime lock (the keep-alive sync takes its own lock first): the foreground
    // runtime takes over the one a background start or keep-alive had for this target.
    let (_claim, mut background) =
        keep_alive::claim_foreground(app, workspace_root, surface_mode).await;
    let mut guard = state.runtime.lock().await;
    let reuse = guard
        .as_ref()
        .filter(|owned| owned.workspace == workspace_root && owned.surface == surface_mode)
        .map(|owned| {
            let payload = owned.process.payload();
            (
                payload.port,
                payload.token.clone(),
                payload.build_hash.clone(),
            )
        });
    if !force_restart {
        if let Some((port, token, build_hash)) = reuse {
            if let Some(mut twin) = background {
                twin.stop().await;
            }
            return Ok((port, token, build_hash));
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
            let coordinates = {
                let payload = owned.process.payload();
                (
                    payload.port,
                    payload.token.clone(),
                    payload.build_hash.clone(),
                )
            };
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
    let process = spawn_runtime(
        &paths,
        std::path::Path::new(workspace_root),
        surface_mode,
        0,
    )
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

/// Hands a just-started runtime its provider keys (`key_seed`); credential
/// reads block, so the fill runs off the async worker.
async fn seed_provider_keys(app: &AppHandle, process: &RuntimeProcess) {
    let payload = process.payload();
    let app = app.clone();
    let seeded = key_seed::seed(payload.port, &payload.token, |params| async move {
        run_blocking(app, move |state| {
            Ok(inject_settings_secrets(
                "updateSettings",
                Some(params),
                &state.credentials,
            ))
        })
        .await
        .ok()
    })
    .await;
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
async fn connect_runtime(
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
        .health(coordinates.0, &coordinates.1)
        .await
    {
        eprintln!(
            "[sidecar] health failed on 127.0.0.1:{}; restarting owned runtime: {error}",
            coordinates.0
        );
        runtime_log::sidecar_event(&format!(
            "health failed on 127.0.0.1:{}; restarting owned runtime: {error}",
            coordinates.0
        ));
        coordinates = ensure_runtime(app, state, workspace_root, surface_mode, true).await?;
        state
            .connections
            .health(coordinates.0, &coordinates.1)
            .await
            .map_err(|retry_error| format!("runtime health failed after restart: {retry_error}"))?;
    }
    let (port, token, build_hash) = coordinates;
    state
        .connections
        .connect(port, token, build_hash, ui_locale, move |message| {
            channel.send(message).is_ok()
        })
        .await
        .map_err(|error| {
            eprintln!("[sidecar] websocket attach failed on 127.0.0.1:{port}: {error}");
            error.to_string()
        })
}

/// Secret settings fields owned by the OS credential store. Mirrors
/// `API_KEY_FIELDS` in `packages/runtime/src/settings/settings-redaction.ts`;
/// the runtime never persists these (it redacts them), so the native layer is
/// the only writer. Follow-up: expose the canonical list through the planned
/// browser-safe runtime export instead of mirroring.
const SETTINGS_SECRET_FIELDS: [&str; 15] = [
    "providerApiKey",
    "anthropicApiKey",
    "openRouterApiKey",
    "openAiApiKey",
    "azureApiKey",
    "geminiApiKey",
    "deepSeekApiKey",
    "mistralApiKey",
    "xAiApiKey",
    "groqApiKey",
    "togetherApiKey",
    "fireworksApiKey",
    "customProviderApiKey",
    "exaApiKey",
    "braveApiKey",
];

fn is_blank(value: Option<&serde_json::Value>) -> bool {
    match value {
        None | Some(serde_json::Value::Null) => true,
        Some(serde_json::Value::String(text)) => text.is_empty(),
        Some(_) => false,
    }
}

/// Inject keyring secrets into an `updateSettings` payload so
/// the tokens travel only over the native authenticated transport and never
/// through the webview. Existing non-empty values win (a user-supplied key in
/// the same call is honored).
/// Per-slot credential keys follow the browser-safe contract in
/// `settings-redaction.ts` (`customSlotCredentialKey`): the default slot rides
/// the legacy top-level field, extra `custom:<id>` slots get a flat
/// `customProvider:<id>:apiKey` credential key. Do not fork the naming here.
fn custom_slot_credential_key(slot_id: &str) -> String {
    if slot_id.is_empty() || slot_id == "default" {
        return "customProviderApiKey".to_owned();
    }
    format!("customProvider:{slot_id}:apiKey")
}

/// Credential key of a catalog provider's API key (`providerApiKeys[id]`).
/// Mirrors `keyedProviderCredentialKey` in `settings-redaction.ts`.
fn keyed_provider_credential_key(provider_id: &str) -> String {
    format!("providerApiKey:{provider_id}")
}

pub(crate) fn inject_settings_secrets(
    method: &str,
    params: Option<serde_json::Value>,
    credentials: &credentials::CredentialStore,
) -> serde_json::Value {
    let mut params = params.unwrap_or_else(|| serde_json::Value::Object(Default::default()));
    let fields: &[&str] = if method == "updateSettings" {
        &SETTINGS_SECRET_FIELDS
    } else {
        &[]
    };
    if let Some(settings) = params
        .get_mut("settings")
        .and_then(|value| value.as_object_mut())
    {
        for field in fields {
            if is_blank(settings.get(*field)) {
                if let Ok(Some(secret)) = credentials.get(field) {
                    settings.insert((*field).to_owned(), serde_json::Value::String(secret));
                }
            }
        }
        if method == "updateSettings" {
            if let Some(slots) = settings
                .get_mut("customProviders")
                .and_then(|value| value.as_array_mut())
            {
                for slot in slots {
                    let Some(slot_object) = slot.as_object_mut() else {
                        continue;
                    };
                    let Some(slot_id) = slot_object.get("id").and_then(|value| value.as_str())
                    else {
                        continue;
                    };
                    let key = custom_slot_credential_key(slot_id);
                    // The default slot's secret rides the legacy top-level
                    // field above; only blank slots get the keyring value so a
                    // deliberately typed renderer key is never overwritten.
                    if is_blank(slot_object.get("apiKey")) {
                        if let Ok(Some(secret)) = credentials.get(&key) {
                            slot_object
                                .insert("apiKey".to_owned(), serde_json::Value::String(secret));
                        }
                    }
                }
            }
            // Catalog providers: the runtime keeps their ids (values redacted)
            // in `providerApiKeys`; fill each blank entry from the keyring.
            if let Some(keys) = settings
                .get_mut("providerApiKeys")
                .and_then(|value| value.as_object_mut())
            {
                for (provider_id, value) in keys.iter_mut() {
                    if !is_blank(Some(value)) {
                        continue;
                    }
                    let key = keyed_provider_credential_key(provider_id);
                    if let Ok(Some(secret)) = credentials.get(&key) {
                        *value = serde_json::Value::String(secret);
                    }
                }
            }
        }
    }
    params
}

#[tauri::command]
async fn execute_runtime_action(
    app: AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    mut request: IpcRequest,
    project_id: Option<String>,
) -> Result<IpcResponse, String> {
    // Host paths come only from native grants (fail closed); one table.
    if let Some(key) = renderer_paths::renderer_path_key(&request) {
        return Err(format!(
            "{}.{key} must come from the native picker",
            request.method
        ));
    }
    // A project is named by id; the root is the one the runtime lists for it.
    if let Some(project_id) = project_id {
        let root = resolve_project_root(&state, &connection_id, &project_id).await?;
        project_addressing::address_request(&mut request, &root)?;
    }
    // Only secret-bearing methods are touched; every other call keeps its
    // original params (including `undefined`) byte-for-byte.
    // Keychain reads block, so they run off the async worker.
    if request.method == "updateSettings" {
        let method = request.method.clone();
        let params = request.params.take();
        request.params = Some(
            run_blocking(app, move |state| {
                Ok(inject_settings_secrets(&method, params, &state.credentials))
            })
            .await?,
        );
    }
    state
        .connections
        .execute(&connection_id, request)
        .await
        .map_err(|error| error.to_string())
}

/// The root of chat project `project_id`, as the runtime lists it (`project_addressing`).
async fn resolve_project_root(
    state: &AppState,
    connection_id: &str,
    project_id: &str,
) -> Result<String, String> {
    let listing = state
        .connections
        .execute(
            connection_id,
            IpcRequest {
                id: format!("tauri-project-{}", uuid::Uuid::new_v4()),
                method: "listProjects".to_owned(),
                session_id: None,
                params: None,
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    project_addressing::project_root(
        &listing.result.unwrap_or(serde_json::Value::Null),
        project_id,
    )
}

/// Cancel the runtime action sent under `request_id` (the renderer's abort of one request). The
/// runtime sees the caller give up and starts nothing new; the renderer's pending call
/// answers with a cancelled error.
#[tauri::command]
fn cancel_runtime_action(state: State<'_, AppState>, request_id: String) -> bool {
    state.connections.cancel_action(&request_id)
}

/// Consume a picker grant and forward the authorized document path to the
/// canonical runtime project action. The renderer never receives the path.
#[tauri::command]
async fn attach_project_document_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    project_id: String,
    grant_id: String,
    filename: Option<String>,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::ProjectDocument, false)?;
    let mut params = serde_json::json!({ "id": project_id, "path": path });
    if let Some(filename) = filename {
        params["filename"] = serde_json::Value::String(filename);
    }
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "attachChatProjectDocument".to_owned(),
                session_id: None,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

/// Consume a design-system picker grant (a folder or a file, as picked) and
/// forward the authorized path to the runtime's `importDesignSystem`. The
/// renderer never receives the path.
#[tauri::command]
async fn import_design_system_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    directory: bool,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::DesignSystem, directory)?;
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "importDesignSystem".to_owned(),
                session_id: None,
                params: Some(serde_json::json!({ "path": path })),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

/// Every grant of one kind, consumed; the first invalid one fails the call.
fn consume_design_source_grants(
    state: &AppState,
    grants: Option<&Vec<String>>,
    directory: bool,
) -> Result<Vec<PathBuf>, String> {
    grants
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .map(|grant_id| consume_grant(state, grant_id, GrantPurpose::DesignSource, directory))
        .collect()
}

/// "Set up your design system": consume the picked folders / `.fig` files /
/// PowerPoint templates / assets and forward them with the typed fields to the runtime's
/// `createDesignSystemSetupProject`: it clones GitHub URLs itself (with the
/// user's git credentials), captures website addresses (`urls`) once, creates
/// the design_system project and attaches its brief files and read-only paths
/// host-side — the renderer never receives or relays a path.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn prepare_design_system_setup_from_grants(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
    blurb: Option<String>,
    notes: Option<String>,
    github_urls: Option<Vec<String>>,
    urls: Option<Vec<String>>,
    folder_grants: Option<Vec<String>>,
    fig_grants: Option<Vec<String>>,
    office_grants: Option<Vec<String>>,
    asset_grants: Option<Vec<String>>,
) -> Result<IpcResponse, String> {
    let folders = consume_design_source_grants(&state, folder_grants.as_ref(), true)?;
    let fig_files = consume_design_source_grants(&state, fig_grants.as_ref(), false)?;
    let office_files = consume_design_source_grants(&state, office_grants.as_ref(), false)?;
    let asset_files = consume_design_source_grants(&state, asset_grants.as_ref(), false)?;
    let mut params = serde_json::json!({
        "name": name,
        "githubUrls": github_urls.unwrap_or_default(),
        "urls": urls.unwrap_or_default(),
        "folders": folders,
        "figFiles": fig_files,
        "officeFiles": office_files,
        "assetFiles": asset_files,
    });
    if let Some(blurb) = blurb {
        params["blurb"] = serde_json::Value::String(blurb);
    }
    if let Some(notes) = notes {
        params["notes"] = serde_json::Value::String(notes);
    }
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "createDesignSystemSetupProject".to_owned(),
                session_id: None,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

/// Consume a picker grant and append the authorized read-only path to the
/// project manifest through the canonical runtime action. The renderer never
/// receives the path.
#[tauri::command]
async fn attach_project_read_only_path_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    project_id: String,
    grant_id: String,
    label: Option<String>,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::ProjectReadOnlyPath, true)?;
    let mut params = serde_json::json!({ "id": project_id, "path": path });
    if let Some(label) = label {
        params["label"] = serde_json::Value::String(label);
    }
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "attachChatProjectReadOnlyPath".to_owned(),
                session_id: None,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

/// Look at a folder grant without consuming it and forward the authorized path
/// to the runtime's read-only `getFolderIndexPlan`; the confirmation that
/// follows still adds the folder with the same grant. The renderer never
/// receives the path.
#[tauri::command]
async fn get_folder_index_plan_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    purpose: GrantPurpose,
) -> Result<IpcResponse, String> {
    if !matches!(
        purpose,
        GrantPurpose::ProjectReadOnlyPath | GrantPurpose::WorkingFolder
    ) {
        return Err("path grant is not a folder to index".to_owned());
    }
    let grant = take_grant(&state, &grant_id, purpose, true)?;
    let path = recent_workspaces::canonical_path(&grant.path)
        .map_err(|error| format!("selected path is unavailable: {error}"));
    restore_grant(&state, &grant_id, grant);
    let path = path?;
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "getFolderIndexPlan".to_owned(),
                session_id: None,
                params: Some(serde_json::json!({ "path": path })),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn disconnect_runtime(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<(), String> {
    state
        .connections
        .disconnect(&connection_id)
        .await
        .map_err(|error| error.to_string())
}

/// Stop the owned runtime. Only processes this shell started are stopped;
/// attached runtimes are never killed as if owned.
/// Consume a picker grant and attach the authorized directory as the chat
/// session's working folder through the canonical runtime action. The renderer
/// never receives the path beyond the display copy it already had; it names
/// the displayed chat as `session_id` (session-scoped envelope).
#[tauri::command]
async fn set_working_folder_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    session_id: Option<String>,
    project_id: Option<String>,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::WorkingFolder, true)?;
    // With a project id the folder is the project's, for every chat of it.
    let session_id = if project_id.is_none() {
        session_id
    } else {
        None
    };
    let (method, params) = match project_id {
        Some(id) => (
            "setChatProjectWorkingFolder",
            serde_json::json!({ "id": id, "path": path }),
        ),
        None => ("setChatWorkingFolder", serde_json::json!({ "path": path })),
    };
    let response = state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: method.to_owned(),
                session_id,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    recent_workspaces::remember_granted_folder(
        &mut state.granted_folders.lock().expect("granted folders lock"),
        path,
    );
    Ok(response)
}

/// Schemes the OS opener may be handed: web links and `mailto:` (the email
/// draft card's "Open in Mail"). No filesystem or custom-scheme opens.
fn external_scheme_allowed(scheme: &str) -> bool {
    matches!(
        scheme.to_ascii_lowercase().as_str(),
        "http" | "https" | "mailto"
    )
}

/// Open an external URL (citations, docs links, mail drafts) through the OS
/// opener. The URL is validated to a safe scheme.
#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|_| "invalid url".to_owned())?;
    if !external_scheme_allowed(parsed.scheme()) {
        return Err("only http(s) and mailto urls can be opened".to_owned());
    }
    app.opener()
        .open_url(parsed.to_string(), None::<&str>)
        .map_err(|error| error.to_string())
}

impl AppState {
    /// Drop every connection and stop the runtime this shell started.
    async fn stop_owned_runtime(&self) {
        self.connections.disconnect_all().await;
        let mut guard = self.runtime.lock().await;
        if let Some(mut owned) = guard.take() {
            owned.process.stop().await;
        }
        self.set_owned_workspace(None);
    }

    fn set_owned_workspace(&self, workspace: Option<PathBuf>) {
        *self
            .owned_workspace
            .lock()
            .unwrap_or_else(|poison| poison.into_inner()) = workspace;
    }

    /// Roots a displayed path may live under: the Mokun data dir, the owned
    /// workspace and working folders the user picked this session.
    fn managed_roots(&self) -> Result<Vec<PathBuf>, String> {
        let mut roots = vec![recent_workspaces::mokun_data_root()?];
        roots.extend(
            self.owned_workspace
                .lock()
                .unwrap_or_else(|poison| poison.into_inner())
                .clone(),
        );
        roots.extend(
            self.granted_folders
                .lock()
                .expect("granted folders lock")
                .iter()
                .cloned(),
        );
        Ok(roots)
    }
}

#[tauri::command]
async fn stop_runtime(state: State<'_, AppState>, connection_id: String) -> Result<(), String> {
    let _ = state.connections.disconnect(&connection_id).await;
    state.stop_owned_runtime().await;
    Ok(())
}

/// Bound on the exit-time stop: a runtime still spawning holds the owner lock
/// for up to the ready-line timeout, and the app must not hang on quit. The
/// kill-on-drop child and the platform process guard cover what this misses.
const EXIT_STOP_TIMEOUT: Duration = Duration::from_secs(5);

/// Tauri may `process::exit` without dropping managed state, so the owned
/// runtime and the companion listener are stopped explicitly on `Exit`.
fn stop_owned_processes_on_exit(app: &AppHandle) {
    tauri::async_runtime::block_on(async {
        let _ = tokio::time::timeout(EXIT_STOP_TIMEOUT, async {
            app.state::<AppState>().stop_owned_runtime().await;
            app.state::<AppState>().pool.lock().await.stop_all().await;
            app.state::<companion::CompanionManager>().stop().await;
            app.state::<keep_alive::KeepAliveRuntimes>()
                .stop_all()
                .await;
        })
        .await;
    });
}

#[tauri::command]
fn get_desktop_capabilities() -> ClientCapabilities {
    let apple = platform_id() == "macos";
    let home_dir = dirs::home_dir()
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_default();
    ClientCapabilities {
        platform: platform_id(),
        chat_streaming: true,
        sessions_projects: true,
        inspector_canvas: true,
        workspace_editor: true,
        mcp_skills_memory_settings: true,
        read_aloud: apple,
        file_dialogs: true,
        sidecar_runtime: true,
        auto_update: app_update::supported(),
        // Measured, not inferred: this build pins the sandbox floor in the
        // sidecar spawn (TSEC-3 non-downgradable require).
        os_shell_sandbox_required: true,
        home_dir,
        translucent_ground: desktop::translucent_ground(),
    }
}

/// Native file picker. Returns an opaque grant id; the frontend never receives
/// a path it can hand to an unrelated command.
#[tauri::command]
async fn show_file_picker(
    app: AppHandle,
    state: State<'_, AppState>,
    options: Option<FilePickerOptions>,
) -> Result<Option<SelectedPathGrant>, String> {
    let options = options.unwrap_or_default();
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let mut builder = app.dialog().file();
    if let Some(title) = options.title.as_deref() {
        builder = builder.set_title(title);
    }
    if let Some(extensions) = options
        .extensions
        .as_ref()
        .filter(|items| !items.is_empty())
    {
        let refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        builder = builder.add_filter("Supported files", &refs);
    }
    if options.directory.unwrap_or(false) {
        builder.pick_folder(move |path| {
            let resolved = path.and_then(|file| file.into_path().ok());
            let _ = tx.send(resolved);
        });
    } else {
        builder.pick_file(move |path| {
            let resolved = path.and_then(|file| file.into_path().ok());
            let _ = tx.send(resolved);
        });
    }
    let selected = rx.await.map_err(|_| "file picker unavailable".to_owned())?;
    let Some(path) = selected else {
        return Ok(None);
    };
    let grant_id = uuid::Uuid::new_v4().to_string();
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string());
    let purpose = options.purpose.unwrap_or(GrantPurpose::Open);
    let recent = if purpose == GrantPurpose::Workspace && options.directory.unwrap_or(false) {
        let _guard = state
            .recent_workspaces
            .lock()
            .map_err(|_| "recent workspace store is unavailable".to_owned())?;
        let data_root = recent_workspaces::mokun_data_root()?;
        Some(recent_workspaces::record(&data_root, &path)?)
    } else {
        None
    };
    state.grants.lock().expect("grants lock").insert(
        grant_id.clone(),
        PathGrant {
            path: path.clone(),
            purpose,
            directory: options.directory.unwrap_or(false),
            created_at: Instant::now(),
        },
    );
    Ok(Some(SelectedPathGrant {
        grant_id,
        name,
        recent_id: recent.as_ref().map(|entry| entry.id.clone()),
        display_path: recent.map(|entry| entry.display_path).or_else(|| {
            // Working-folder picks need a display path so the chip can update
            // immediately and so a grant-consume failure can fall back to IPC.
            if matches!(
                purpose,
                GrantPurpose::WorkingFolder | GrantPurpose::ChatFolder | GrantPurpose::EngineFile
            ) {
                Some(path.to_string_lossy().into_owned())
            } else {
                None
            }
        }),
    }))
}

/// Run keychain / disk work off the async worker and the main thread.
async fn run_blocking<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&AppState) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<AppState>()))
        .await
        .map_err(|error| format!("background task failed: {error}"))?
}

#[tauri::command]
async fn prepare_chat_workspace(app: AppHandle) -> Result<SelectedPathGrant, String> {
    run_blocking(app, |state| {
        let data_root = recent_workspaces::mokun_data_root()?;
        let workspace = recent_workspaces::ensure_chat_workspace(&data_root)?;
        // Record the shared chat workspace so the renderer can persist a durable
        // native lease for it (chat boots resolve without a display path).
        let _guard = state
            .recent_workspaces
            .lock()
            .map_err(|_| "recent workspace store is unavailable".to_owned())?;
        let recent = recent_workspaces::record(&data_root, &workspace)?;
        let mut grant = issue_workspace_grant(state, workspace, Some(&recent));
        grant.name = "Mokun Chat".to_string();
        Ok(grant)
    })
    .await
}

#[tauri::command]
async fn list_recent_workspaces(
    app: AppHandle,
) -> Result<Vec<recent_workspaces::RecentWorkspace>, String> {
    run_blocking(app, |state| {
        let _guard = state
            .recent_workspaces
            .lock()
            .map_err(|_| "recent workspace store is unavailable".to_owned())?;
        recent_workspaces::list(&recent_workspaces::mokun_data_root()?)
    })
    .await
}

/// Chat and design projects for the start screen, read from the runtime-owned
/// index before any runtime is connected. Read-only; a missing or corrupt
/// index lists as empty.
#[tauri::command]
async fn list_chat_project_recents(
    app: AppHandle,
) -> Result<Vec<chat_projects::ChatProjectRecent>, String> {
    run_blocking(app, |_| {
        Ok(chat_projects::list(&recent_workspaces::mokun_data_root()?))
    })
    .await
}

#[tauri::command]
async fn open_recent_workspace(
    app: AppHandle,
    recent_id: String,
) -> Result<SelectedPathGrant, String> {
    run_blocking(app, move |state| {
        let _guard = state
            .recent_workspaces
            .lock()
            .map_err(|_| "recent workspace store is unavailable".to_owned())?;
        let data_root = recent_workspaces::mokun_data_root()?;
        let entry = recent_workspaces::find(&data_root, &recent_id)?;
        let refreshed =
            recent_workspaces::record(&data_root, PathBuf::from(&entry.display_path).as_path())?;
        Ok(issue_workspace_grant(
            state,
            PathBuf::from(&refreshed.display_path),
            Some(&refreshed),
        ))
    })
    .await
}

#[tauri::command]
fn remove_recent_workspace(state: State<'_, AppState>, recent_id: String) -> Result<(), String> {
    let _guard = state
        .recent_workspaces
        .lock()
        .map_err(|_| "recent workspace store is unavailable".to_owned())?;
    recent_workspaces::remove(&recent_workspaces::mokun_data_root()?, &recent_id)
}

/// Reveal the leased workspace in the OS file manager. The lease is resolved
/// natively; the renderer sends only the opaque id.
#[tauri::command]
fn reveal_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_lease_id: String,
) -> Result<(), String> {
    let _guard = state
        .recent_workspaces
        .lock()
        .map_err(|_| "recent workspace store is unavailable".to_owned())?;
    let entry =
        recent_workspaces::find(&recent_workspaces::mokun_data_root()?, &workspace_lease_id)?;
    app.opener()
        .reveal_item_in_dir(entry.display_path)
        .map_err(|error| error.to_string())
}

/// Open or reveal a displayed deliverable/upload/workspace path in the OS.
/// Displayed paths are backend data, not authority: the canonicalized path
/// must resolve inside the app's managed roots (Mokun data dir, the owned
/// workspace, a working folder the user picked this session) or a folder the
/// live runtime's document index keeps searchable, asked natively
/// (`indexed_roots`), or the command fails closed (`resolve_managed_path`).
/// What "open" then does is decided from the file itself (`file_open`).
#[tauri::command]
async fn open_managed_path(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    reveal: Option<bool>,
) -> Result<(), String> {
    let reveal = reveal.unwrap_or(false);
    let resolved = match ensure_managed_path(&state, &path).await {
        Ok(resolved) => resolved,
        Err(refused) if reveal => {
            let kept = indexed_roots::fetch_kept_copies(&state.connections).await;
            recent_workspaces::resolve_managed_path(Path::new(&path), &kept).ok_or(refused)?
        }
        Err(refused) => return Err(refused),
    };
    // The checked canonical path goes to the opener, minus the Windows
    // `\\?\` verbatim prefix that Explorer's `/select` mishandles.
    let target = recent_workspaces::opener_path(&resolved);
    if reveal {
        file_open::show_in_folder(&app, &target)
    } else {
        file_open::open(&app, &target)
    }
}

/// Native save dialog + copy of a displayed deliverable (Swift
/// `ChatCreatedFileActions.download`). The source passes the same managed-root
/// check as `open_managed_path`; the destination is user-authored in the
/// dialog, so the renderer never learns it.
#[tauri::command]
async fn save_managed_file_copy(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    default_filename: Option<String>,
) -> Result<Option<String>, String> {
    if !ensure_managed_path(&state, &path).await?.is_file() {
        return Err("only files can be saved".to_owned());
    }
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let mut builder = app.dialog().file();
    if let Some(filename) = default_filename.as_deref() {
        builder = builder.set_file_name(filename);
    }
    builder.save_file(move |selected| {
        let resolved = selected.and_then(|file| file.into_path().ok());
        let _ = tx.send(resolved);
    });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(destination) = selected else {
        // User cancelled — no write, no error.
        return Ok(None);
    };
    // The dialog can stay open for minutes: check the source again and copy
    // the canonical path that passed, not the string from before the dialog.
    let source = ensure_managed_path(&state, &path).await?;
    if !source.is_file() {
        return Err("only files can be saved".to_owned());
    }
    let saved = destination.to_string_lossy().into_owned();
    tauri::async_runtime::spawn_blocking(move || std::fs::copy(&source, &destination))
        .await
        .map_err(|error| format!("background task failed: {error}"))?
        .map_err(|error| format!("could not save the file: {error}"))?;
    Ok(Some(saved))
}

/// Stage a recording for the Canvas player (see `media_stream`): a Canvas
/// audio / video format inside the managed roots; answers its token URL.
#[tauri::command]
async fn stage_media_stream(
    state: State<'_, AppState>,
    streams: State<'_, media_stream::MediaStreams>,
    path: String,
) -> Result<String, String> {
    if media_stream::media_mime(Path::new(&path)).is_none() {
        return Err("only recordings stream".to_owned());
    }
    let resolved = ensure_managed_path(&state, &path).await?;
    let token = streams.stage(resolved)?;
    Ok(media_stream::stream_url(&token))
}

#[tauri::command]
fn release_media_stream(streams: State<'_, media_stream::MediaStreams>, url: String) {
    if let Some(token) = media_stream::token_from_path(&url) {
        streams.release(token);
    }
}

/// One `mokun-design:` request: the staged page's folder, proxied to the
/// runtime's artifact route with the private token (`design_preview.rs`).
async fn design_preview_response(
    app: &AppHandle,
    webview_label: &str,
    request: &tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    let previews = app.state::<design_preview::DesignPreviews>();
    let upstream = match design_preview::upstream_for(&previews, webview_label, request) {
        Ok(upstream) => upstream,
        Err(status) => return design_preview::respond(Err(status)),
    };
    let state = app.state::<AppState>();
    let answer = state
        .connections
        .artifact_response(
            &upstream.connection_id,
            &upstream.session_id,
            &upstream.relative_path,
            &upstream.query,
            design_preview::UPSTREAM_TIMEOUT_SECS,
        )
        .await
        .map_err(|_| tauri::http::StatusCode::BAD_GATEWAY);
    design_preview::respond(answer)
}

/// One `mokun-media:` request: main webview only, a staged token, answered
/// in byte ranges.
fn media_response(
    streams: &media_stream::MediaStreams,
    webview_label: &str,
    request: &tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{header, Response, StatusCode};
    let refuse = |status: StatusCode| {
        Response::builder()
            .status(status)
            .body(Vec::new())
            .expect("static response")
    };
    if webview_label != desktop::MAIN_WINDOW_LABEL {
        return refuse(StatusCode::FORBIDDEN);
    }
    let Some(path) =
        media_stream::token_from_path(request.uri().path()).and_then(|token| streams.path(token))
    else {
        return refuse(StatusCode::NOT_FOUND);
    };
    let Some(mime) = media_stream::media_mime(&path) else {
        return refuse(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    };
    let Ok(len) = std::fs::metadata(&path).map(|meta| meta.len()) else {
        return refuse(StatusCode::NOT_FOUND);
    };
    let range_header = request
        .headers()
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let Some((start, end)) = media_stream::byte_range(range_header, len) else {
        return Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{len}"))
            .body(Vec::new())
            .expect("static response");
    };
    let Ok(bytes) = media_stream::read_range(&path, start, end) else {
        return refuse(StatusCode::INTERNAL_SERVER_ERROR);
    };
    let partial = range_header.is_some() || end + 1 < len;
    Response::builder()
        .status(if partial {
            StatusCode::PARTIAL_CONTENT
        } else {
            StatusCode::OK
        })
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, bytes.len().to_string())
        .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"))
        .header(header::CACHE_CONTROL, "no-store")
        .body(bytes)
        .expect("media response")
}

/// Displayed paths are backend data, not authority: `path` must exist and
/// resolve inside the managed roots or a folder the runtime's index keeps
/// searchable (see `open_managed_path`). Returns the canonical path that was
/// checked; callers act on it, never on the original string.
async fn ensure_managed_path(state: &State<'_, AppState>, path: &str) -> Result<PathBuf, String> {
    let candidate = PathBuf::from(path);
    if !candidate.is_absolute() || !candidate.exists() {
        return Err("path is unavailable".to_owned());
    }
    let roots = state.managed_roots()?;
    if let Some(resolved) = recent_workspaces::resolve_managed_path(&candidate, &roots) {
        return Ok(resolved);
    }
    let indexed = indexed_roots::fetch_index_roots(&state.connections).await;
    recent_workspaces::resolve_managed_path(&candidate, &indexed)
        .ok_or_else(|| "path is outside the app's managed roots".to_owned())
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTextOptions {
    pub title: Option<String>,
    pub default_filename: Option<String>,
    pub extensions: Option<Vec<String>>,
}

/// Native save dialog + write for transcript exports. The destination is
/// authored by the user in the OS dialog, so no grant plane is needed — the
/// renderer never learns the resolved path.
#[tauri::command]
async fn save_text_file(
    app: AppHandle,
    options: Option<SaveTextOptions>,
    content: String,
) -> Result<Option<String>, String> {
    let options = options.unwrap_or_default();
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let mut builder = app.dialog().file();
    if let Some(title) = options.title.as_deref() {
        builder = builder.set_title(title);
    }
    if let Some(filename) = options.default_filename.as_deref() {
        builder = builder.set_file_name(filename);
    }
    if let Some(extensions) = options
        .extensions
        .as_ref()
        .filter(|items| !items.is_empty())
    {
        let refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        builder = builder.add_filter("Supported files", &refs);
    }
    builder.save_file(move |path| {
        let resolved = path.and_then(|file| file.into_path().ok());
        let _ = tx.send(resolved);
    });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(path) = selected else {
        // User cancelled — no write, no error.
        return Ok(None);
    };
    let saved = path.to_string_lossy().into_owned();
    tauri::async_runtime::spawn_blocking(move || std::fs::write(&path, content.as_bytes()))
        .await
        .map_err(|error| format!("background task failed: {error}"))?
        .map_err(|error| format!("could not save the file: {error}"))?;
    Ok(Some(saved))
}

/// Native save dialog + HTML→PDF write (Swift `ChatExporter.exportPDF` parity).
/// The destination is user-authored; the renderer never learns the path.
#[tauri::command]
async fn save_pdf_file(
    app: AppHandle,
    options: Option<SaveTextOptions>,
    html: String,
) -> Result<Option<String>, String> {
    let options = options.unwrap_or_default();
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let mut builder = app.dialog().file();
    if let Some(title) = options.title.as_deref() {
        builder = builder.set_title(title);
    }
    if let Some(filename) = options.default_filename.as_deref() {
        builder = builder.set_file_name(filename);
    }
    builder = builder.add_filter("PDF", &["pdf"]);
    builder.save_file(move |path| {
        let resolved = path.and_then(|file| file.into_path().ok());
        let _ = tx.send(resolved);
    });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(path) = selected else {
        return Ok(None);
    };
    let saved = path.to_string_lossy().into_owned();
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::write(&path, pdf_export::html_to_pdf(&html))
    })
    .await
    .map_err(|error| format!("background task failed: {error}"))?
    .map_err(|error| format!("could not save the PDF: {error}"))?;
    Ok(Some(saved))
}

#[tauri::command]
fn open_selected_path(
    app: AppHandle,
    state: State<'_, AppState>,
    grant_id: String,
) -> Result<(), String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::Open, false)?;
    app.opener()
        .open_path(path.to_string_lossy().to_string(), None::<&str>)
        .map_err(|error| error.to_string())
}

/// Install a skill package (.skill / .zip / SKILL.md / folder) from a
/// one-shot file-picker grant. The renderer never learns the path; the
/// resolved path is forwarded to the canonical runtime `installSkill` IPC.
#[tauri::command]
async fn install_skill_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    scope: Option<String>,
    project_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::Open, false)?;
    let scope_value = scope.as_deref().filter(|value| *value == "project");
    let mut params = serde_json::json!({ "path": path.to_string_lossy() });
    if scope_value.is_some() {
        params["scope"] = serde_json::Value::String("project".to_owned());
    }
    let mut request = IpcRequest {
        id: format!("tauri-skill-{}", uuid::Uuid::new_v4()),
        method: "installSkill".to_owned(),
        session_id: None,
        params: Some(params),
    };
    if let Some(project_id) = project_id {
        let root = resolve_project_root(&state, &connection_id, &project_id).await?;
        project_addressing::address_request(&mut request, &root)?;
    }
    let response = state
        .connections
        .execute(&connection_id, request)
        .await
        .map_err(|error| error.to_string())?;
    Ok(response.result.unwrap_or(serde_json::Value::Null))
}

/// Export an installed skill as a `.skill` package to a user-picked
/// destination (Swift `SkillDetailView.exportSkill`). The destination is
/// authored in the native save dialog; the zip bytes are written by the
/// runtime's canonical `exportSkill` IPC, not this shell.
#[tauri::command]
async fn export_skill_to_save_dialog(
    app: AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    skill_id: String,
    title: Option<String>,
    filter_name: Option<String>,
    project_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let default_name = format!("{skill_id}.skill");
    let builder = app
        .dialog()
        .file()
        .set_title(title.as_deref().unwrap_or_default())
        .set_file_name(&default_name)
        .add_filter(
            filter_name.as_deref().unwrap_or("Skill package"),
            &["skill"],
        );
    builder.save_file(move |path| {
        let resolved = path.and_then(|file| file.into_path().ok());
        let _ = tx.send(resolved);
    });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(path) = selected else {
        // User cancelled — no export, no error.
        return Ok(serde_json::json!({ "success": false, "cancelled": true }));
    };
    let mut request = IpcRequest {
        id: format!("tauri-skill-export-{}", uuid::Uuid::new_v4()),
        method: "exportSkill".to_owned(),
        session_id: None,
        params: Some(serde_json::json!({
            "id": skill_id,
            "destinationPath": path.to_string_lossy(),
        })),
    };
    if let Some(project_id) = project_id {
        let root = resolve_project_root(&state, &connection_id, &project_id).await?;
        project_addressing::address_request(&mut request, &root)?;
    }
    let response = state
        .connections
        .execute(&connection_id, request)
        .await
        .map_err(|error| error.to_string())?;
    Ok(response.result.unwrap_or(serde_json::Value::Null))
}

/// Export a zip of the Mokun data folder (Swift Backup `localBackupSection`).
/// Destination is user-authored in the native save dialog; bytes are written
/// by the canonical `exportMokunBackup` IPC.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
async fn export_mokun_backup_to_save_dialog(
    app: AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    default_filename: Option<String>,
    include_logs: Option<bool>,
    include_traces: Option<bool>,
    include_lsp: Option<bool>,
    password: Option<String>,
    title: Option<String>,
    filter_name: Option<String>,
) -> Result<serde_json::Value, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let default_name = default_filename
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| "mokun-backup.zip".to_owned());
    let builder = app
        .dialog()
        .file()
        .set_title(title.as_deref().unwrap_or_default())
        .set_file_name(&default_name)
        .add_filter(filter_name.as_deref().unwrap_or("Mokun backup"), &["zip"]);
    builder.save_file(move |path| {
        let resolved = path.and_then(|file| file.into_path().ok());
        let _ = tx.send(resolved);
    });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(path) = selected else {
        return Ok(serde_json::json!({ "success": false, "cancelled": true }));
    };
    let mut params = serde_json::json!({
        "destinationPath": path.to_string_lossy(),
    });
    if include_logs == Some(true) {
        params["includeLogs"] = serde_json::Value::Bool(true);
    }
    if include_traces == Some(true) {
        params["includeTraces"] = serde_json::Value::Bool(true);
    }
    if include_lsp == Some(true) {
        params["includeLsp"] = serde_json::Value::Bool(true);
    }
    if let Some(password) = password.filter(|value| !value.is_empty()) {
        params["password"] = serde_json::Value::String(password);
    }
    let response = state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-backup-export-{}", uuid::Uuid::new_v4()),
                method: "exportMokunBackup".to_owned(),
                session_id: None,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    Ok(response.result.unwrap_or(serde_json::Value::Null))
}

/// Import a Mokun backup zip from a one-shot file-picker grant. The renderer
/// never learns the path; Rust forwards it to `importMokunBackup`.
#[tauri::command]
async fn import_mokun_backup_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    mode: Option<String>,
    password: Option<String>,
) -> Result<serde_json::Value, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::Open, false)?;
    let mode_value = match mode.as_deref() {
        Some("replace") => "replace",
        _ => "merge",
    };
    let mut params = serde_json::json!({
        "archivePath": path.to_string_lossy(),
        "mode": mode_value,
    });
    if let Some(password) = password.filter(|value| !value.is_empty()) {
        params["password"] = serde_json::Value::String(password);
    }
    let response = state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-backup-import-{}", uuid::Uuid::new_v4()),
                method: "importMokunBackup".to_owned(),
                session_id: None,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    Ok(response.result.unwrap_or(serde_json::Value::Null))
}

/// The browser pane's next frame as raw bytes (`ipc::Response` reaches the
/// webview as an `ArrayBuffer`, not a JSON number array).
#[tauri::command]
async fn read_browser_pane_frame(
    state: State<'_, AppState>,
    connection_id: String,
    session_id: String,
    after_seq: u64,
    wait_ms: u64,
) -> Result<tauri::ipc::Response, String> {
    state
        .connections
        .fetch_browser_pane_frame(&connection_id, &session_id, after_seq, wait_ms)
        .await
        .map(tauri::ipc::Response::new)
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn prepare_artifact_preview(
    state: State<'_, AppState>,
    connection_id: String,
    session_id: String,
    relative_path: String,
) -> Result<PreviewHandle, String> {
    artifact_preview::validate_ref(&relative_path).map_err(|error| error.to_string())?;
    let (mime_type, bytes) = state
        .connections
        .fetch_artifact(
            &connection_id,
            &session_id,
            &relative_path,
            None,
            &artifact_preview::ExportOptions::default(),
        )
        .await
        .map_err(|error| error.to_string())?;
    state
        .previews
        .register(&session_id, &relative_path, &mime_type, bytes)
        .map_err(|error| error.to_string())
}

/// The prepared artifact's bytes (`ipc::Response` reaches the webview as an
/// `ArrayBuffer`); its mime type and kind are the `PreviewHandle`'s.
#[tauri::command]
async fn read_artifact_preview(
    state: State<'_, AppState>,
    preview_id: String,
) -> Result<tauri::ipc::Response, String> {
    let bytes = state
        .previews
        .bytes(&preview_id)
        .ok_or_else(|| artifact_preview::PreviewError::NotFound.to_string())?;
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}

#[tauri::command]
fn close_artifact_preview(state: State<'_, AppState>, preview_id: String) -> Result<(), String> {
    state.previews.close(&preview_id);
    Ok(())
}

#[tauri::command]
async fn credential_status(
    app: AppHandle,
    keys: Vec<String>,
) -> Result<Vec<CredentialStatus>, String> {
    run_blocking(app, move |state| {
        let persistent = state.credentials.is_persistent();
        Ok(keys
            .into_iter()
            .map(|key| CredentialStatus {
                present: state.credentials.contains(&key),
                persistent,
                key,
            })
            .collect())
    })
    .await
}

/// Off the main thread: a locked keyring answers only after the person unlocks it.
#[tauri::command]
async fn set_credential(app: AppHandle, key: String, value: String) -> Result<(), String> {
    run_blocking(app, move |state| {
        state
            .credentials
            .set(&key, &value)
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
async fn clear_credential(app: AppHandle, key: String) -> Result<(), String> {
    run_blocking(app, move |state| {
        state
            .credentials
            .clear(&key)
            .map_err(|error| error.to_string())
    })
    .await
}

/// WebKitGTK's accelerated rendering paths need a working EGL/GL driver. On
/// VMs, arm64 GPUs, and Wayland sessions without a usable EGL display, WebKit
/// aborts the process with `EGL_BAD_PARAMETER`/`EGL_NOT_INITIALIZED` before the
/// first frame. Disable the DMA-BUF renderer and accelerated compositing by
/// default so the app starts everywhere; opt back in with
/// `MOKUN_ENABLE_DMABUF=1` (or set the WebKit vars yourself).
#[cfg(target_os = "linux")]
fn apply_linux_webview_defaults() {
    if std::env::var_os("MOKUN_ENABLE_DMABUF").is_some() {
        return;
    }
    for key in [
        "WEBKIT_DISABLE_DMABUF_RENDERER",
        "WEBKIT_DISABLE_COMPOSITING_MODE",
    ] {
        if std::env::var_os(key).is_none() {
            std::env::set_var(key, "1");
        }
    }
}

#[cfg(not(target_os = "linux"))]
fn apply_linux_webview_defaults() {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    apply_linux_webview_defaults();
    let builder = tauri::Builder::default();
    // macOS keeps the OS menu bar. The frameless Windows/Linux window renders
    // the same command set in-window (`AppMenu.tsx`): a native menu would be
    // hidden (Windows) or stacked above the webview (GTK).
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(desktop::build_menu)
        .on_menu_event(desktop::handle_menu_event);
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        // The app draws its own window chrome on every platform: a saved
        // `decorated: true` (an older build's state file) would add the OS
        // title bar above it, so decorations are never saved or restored.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        - tauri_plugin_window_state::StateFlags::DECORATIONS,
                )
                .build(),
        )
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // An autostart that fires while the app already runs must not pull its window forward;
            // a link it carries still does (`deep_link::forward`).
            if !tray::policy::is_background_launch(&argv) {
                desktop::focus_main_window(app);
            }
            deep_link::forward(app, deep_link::app_links_in(argv));
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![tray::BACKGROUND_ARG]),
        ))
        .manage(tray::TrayState::default())
        .manage(deep_link::DeepLinkState::default())
        .manage(app_update::AppUpdater::default())
        .manage(AppState::default())
        .manage(terminal_runtimes::TerminalRuntimes::default())
        .manage(companion::CompanionManager::default())
        .manage(keep_alive::KeepAliveRuntimes::default())
        .manage(mcp_app_view::McpAppViews::default())
        .manage(mcp_bundle::McpBundlePaths::default())
        .register_uri_scheme_protocol(mcp_app_view::MCP_APP_SCHEME, |ctx, request| {
            let views = ctx.app_handle().state::<mcp_app_view::McpAppViews>();
            mcp_app_view::respond(&views, &request)
        })
        .manage(design_preview::DesignPreviews::default())
        .manage(artifact_export::ExportJobs::default())
        .register_asynchronous_uri_scheme_protocol(
            design_preview::DESIGN_SCHEME,
            |ctx, request, responder| {
                let app = ctx.app_handle().clone();
                let label = ctx.webview_label().to_owned();
                tauri::async_runtime::spawn(async move {
                    responder.respond(design_preview_response(&app, &label, &request).await);
                });
            },
        )
        .manage(media_stream::MediaStreams::default())
        .manage(speech_bridge::SpeechStreams::default())
        .register_asynchronous_uri_scheme_protocol(
            media_stream::MEDIA_SCHEME,
            |ctx, request, responder| {
                let app = ctx.app_handle().clone();
                let label = ctx.webview_label().to_owned();
                // Disk reads stay off the webview's thread.
                tauri::async_runtime::spawn_blocking(move || {
                    let streams = app.state::<media_stream::MediaStreams>();
                    responder.respond(media_response(&streams, &label, &request));
                });
            },
        )
        .setup(|app| {
            #[cfg(target_os = "linux")]
            design_preview::enable_cors_on_linux(app.handle());
            #[cfg(target_os = "linux")]
            media_permission::allow_microphone_on_linux(app.handle());
            #[cfg(windows)]
            media_permission::allow_microphone_on_windows(app.handle());
            companion::restore_on_launch(app.handle());
            tray::init(app.handle());
            deep_link::init(app.handle());
            if let Ok(cache) = app.path().app_cache_dir() {
                file_open::sweep_page_copies(&cache);
            }
            app_update::start(app.handle());
            #[cfg(not(target_os = "macos"))]
            desktop::fit_main_window_to_screen(app.handle());
            #[cfg(not(target_os = "macos"))]
            desktop::make_main_window_native(app.handle());
            Ok(())
        })
        .on_page_load(|webview, payload| {
            // A (re)loading main webview has no listener until it drains the queue again; one that
            // survived a plain navigation is told to drain when the page has loaded.
            if webview.label() != "main" {
                return;
            }
            match payload.event() {
                tauri::webview::PageLoadEvent::Started => webview
                    .app_handle()
                    .state::<deep_link::DeepLinkState>()
                    .rearm(),
                tauri::webview::PageLoadEvent::Finished => {
                    let _ = tauri::Emitter::emit(webview.app_handle(), deep_link::REARM_EVENT, ());
                }
            }
        })
        .on_window_event(|window, event| {
            chat_attachments::handle_window_event(window, event);
            import_assistants::handle_window_event(window, event);
            tray::handle_window_event(window, event);
        })
        .invoke_handler(tauri::generate_handler![
            connect_runtime,
            execute_runtime_action,
            cancel_runtime_action,
            deep_link::take_pending_deep_links,
            read_browser_pane_frame,
            speech_bridge::speech_stream_open,
            speech_bridge::speech_stream_cancel,
            speech_bridge::speech_talk_audio,
            speech_bridge::speech_dictate,
            audio_input::microphone_list,
            audio_input::microphone_start,
            audio_input::microphone_stop,
            attach_project_document_from_grant,
            attach_project_read_only_path_from_grant,
            get_folder_index_plan_from_grant,
            import_design_system_from_grant,
            prepare_design_system_setup_from_grants,
            design_handoff::prepare_design_handoff_into_workspace,
            design_sources::link_design_repository,
            set_working_folder_from_grant,
            model_folders::use_model_folder_from_grant,
            model_folders::use_listed_model_folder,
            model_folders::open_model_folder,
            model_folders::show_model_file,
            chat_attachments::show_chat_attachment_picker,
            chat_attachments::attach_chat_file_from_grant,
            chat_attachments::attach_brief_file_from_grant,
            chat_attachments::add_project_library_file_from_grant,
            browser_pane_files::answer_browser_file_prompt,
            open_external_url,
            disconnect_runtime,
            stop_runtime,
            get_desktop_capabilities,
            desktop::set_window_ground_theme,
            window_menu::show_window_system_menu,
            app_update::app_update_status,
            app_update::app_update_check,
            app_update::app_update_restart,
            launch_flags::get_launch_flags,
            show_file_picker,
            save_text_file,
            save_binary::save_binary_file,
            open_source_licenses::open_source_licenses_info,
            open_source_licenses::open_source_licenses_chunk,
            open_source_licenses::open_source_licenses_search,
            save_pdf_file,
            install_skill_from_grant,
            mcp_bundle::preview_mcp_bundle_from_grant,
            mcp_bundle::install_mcp_bundle,
            export_skill_to_save_dialog,
            export_mokun_backup_to_save_dialog,
            import_mokun_backup_from_grant,
            setup_share::export_setup_bundle_to_save_dialog,
            setup_share::preview_setup_bundle_from_grant,
            setup_share::import_setup_bundle_from_grant,
            import_assistants::preview_import_from_picker,
            import_assistants::preview_import_from_drop,
            import_assistants::forget_import_paths,
            prepare_chat_workspace,
            list_recent_workspaces,
            keep_alive::set_keep_alive_workspaces,
            runtime_pool::probe_workspace_runtimes,
            runtime_pool::sleep_workspace_runtime,
            terminal_runtimes::terminal_action,
            recent_workspaces::resolve_folder_paths,
            keep_alive::background_chat_status,
            keep_alive::background_chat_action,
            list_chat_project_recents,
            open_recent_workspace,
            remove_recent_workspace,
            reveal_workspace,
            open_managed_path,
            file_open::open_page_in_browser,
            file_open::open_project_file,
            save_managed_file_copy,
            artifact_export::save_artifact_export,
            artifact_export::cancel_artifact_export,
            diagnostics_export::save_diagnostics_export,
            open_selected_path,
            prepare_artifact_preview,
            read_artifact_preview,
            close_artifact_preview,
            mcp_app_view::stage_mcp_app_view,
            mcp_app_view::release_mcp_app_view,
            design_preview::stage_design_preview,
            design_preview::release_design_preview,
            stage_media_stream,
            release_media_stream,
            credential_status,
            set_credential,
            clear_credential,
            companion::companion_status,
            companion::companion_set_enabled,
            companion::companion_set_port,
            companion::companion_set_network_access,
            companion::companion_new_pairing,
            companion::companion_revoke_device,
            companion::companion_revoke_all,
            companion::companion_set_allow_code_chats,
            companion::companion_pairing_link,
            host_time_zone::set_host_time_zone,
            tray::tray_update,
            tray::tray_status,
            tray::tray_quit,
            tray::tray_quit_cancel,
            tray::tray_set_unsaved,
            tray::autostart_status,
            tray::autostart_set,
        ])
        .build(tauri::generate_context!())
        .expect("error while building the Mokun Tauri application")
        .run(|app, event| match event {
            tauri::RunEvent::ExitRequested { api, code, .. }
                if tray::should_prevent_exit(app, code.is_some()) =>
            {
                api.prevent_exit();
            }
            tauri::RunEvent::Exit => stop_owned_processes_on_exit(app),
            _ => {}
        });
}
