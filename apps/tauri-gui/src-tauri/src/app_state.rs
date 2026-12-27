//! Managed state of the shell and the helpers that reach it.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex as StdMutex;

use tauri::{AppHandle, Manager};
use tokio::sync::Mutex;

use crate::artifact_preview::PreviewRegistry;
use crate::credentials::CredentialStore;
use crate::grants::PathGrant;
use crate::runtime_connection::ConnectionManager;
use crate::sidecar::RuntimeProcess;
use crate::{recent_workspaces, runtime_pool};

pub(crate) struct OwnedRuntime {
    pub(crate) process: RuntimeProcess,
    /// Workspace the owned runtime was started for; a different request
    /// restarts it so switching folders takes effect.
    pub(crate) workspace: String,
    /// Runtime surface (code/chat) the owned runtime was started for; a
    /// different request restarts it so switching surfaces takes effect.
    pub(crate) surface: String,
}

pub struct AppState {
    pub(crate) connections: ConnectionManager,
    pub(crate) previews: PreviewRegistry,
    pub(crate) credentials: CredentialStore,
    pub(crate) runtime: Mutex<Option<OwnedRuntime>>,
    /// Code runtimes of other workspaces, kept warm (`runtime_pool.rs`). Lock order: `runtime`
    /// before `pool`, never the reverse.
    pub(crate) pool: Mutex<runtime_pool::RuntimePool>,
    /// Workspace of the owned runtime, readable without `runtime`'s lock
    /// (held for the whole spawn) so path checks never drop the root.
    pub(crate) owned_workspace: StdMutex<Option<PathBuf>>,
    pub(crate) grants: StdMutex<HashMap<String, PathGrant>>,
    /// Working folders the user picked through the native dialog this app
    /// session. Citations into these folders may be opened (folder cowork);
    /// the renderer never adds to this set.
    pub(crate) granted_folders: StdMutex<Vec<PathBuf>>,
    pub(crate) recent_workspaces: StdMutex<()>,
    /// Export paths the user picked for the running import flow (`import_assistants.rs`);
    /// the renderer never names or reads them.
    pub(crate) import_paths: StdMutex<Vec<PathBuf>>,
    /// What the user last dropped on the main window, until an import drop zone reads it.
    pub(crate) import_drop: StdMutex<Vec<PathBuf>>,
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

impl AppState {
    /// Drop every connection and stop the runtime this shell started.
    pub(crate) async fn stop_owned_runtime(&self) {
        self.connections.disconnect_all().await;
        let mut guard = self.runtime.lock().await;
        if let Some(mut owned) = guard.take() {
            owned.process.stop().await;
        }
        self.set_owned_workspace(None);
    }

    pub(crate) fn set_owned_workspace(&self, workspace: Option<PathBuf>) {
        *self
            .owned_workspace
            .lock()
            .unwrap_or_else(|poison| poison.into_inner()) = workspace;
    }

    /// Roots a displayed path may live under: the Mokun data dir, the owned
    /// workspace and working folders the user picked this session.
    pub(crate) fn managed_roots(&self) -> Result<Vec<PathBuf>, String> {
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

/// Run keychain / disk work off the async worker and the main thread.
pub(crate) async fn run_blocking<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&AppState) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<AppState>()))
        .await
        .map_err(|error| format!("background task failed: {error}"))?
}
