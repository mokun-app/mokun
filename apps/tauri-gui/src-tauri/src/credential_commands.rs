//! Renderer access to the credential store: status, set and clear, never a read.

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::app_state::run_blocking;
use crate::credentials::CredentialHome;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialStatus {
    pub key: String,
    pub present: bool,
    pub persistent: bool,
    pub store: CredentialHome,
}

#[tauri::command]
pub(crate) async fn credential_status(
    app: AppHandle,
    keys: Vec<String>,
) -> Result<Vec<CredentialStatus>, String> {
    run_blocking(app, move |state| {
        let store = state.credentials.home();
        let persistent = state.credentials.survives_restart(store);
        Ok(keys
            .into_iter()
            .map(|key| CredentialStatus {
                present: state.credentials.contains(&key),
                persistent,
                store,
                key,
            })
            .collect())
    })
    .await
}

/// Off the main thread: a locked keyring answers only after the person unlocks it.
#[tauri::command]
pub(crate) async fn set_credential(
    app: AppHandle,
    key: String,
    value: String,
) -> Result<(), String> {
    run_blocking(app, move |state| {
        state
            .credentials
            .set(&key, &value)
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub(crate) async fn clear_credential(app: AppHandle, key: String) -> Result<(), String> {
    run_blocking(app, move |state| {
        state
            .credentials
            .clear(&key)
            .map_err(|error| error.to_string())
    })
    .await
}
