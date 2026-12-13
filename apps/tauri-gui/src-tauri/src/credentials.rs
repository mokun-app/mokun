//! OS-backed credential storage adapter.
//!
//! Credentials are supplied to the runtime as settings payloads and are never
//! persisted to plaintext disk, renderer storage, or logs. When the OS store
//! is unavailable (for example a locked Linux Secret Service), a `set` falls
//! back to an explicit in-memory entry for the process lifetime and
//! `is_persistent` turns false while any such entry exists or the store does
//! not answer — it never silently writes plaintext.

use std::collections::HashMap;
use std::sync::Mutex;

/// Keychain service name shared by every Mokun credential.
pub const SERVICE: &str = "app.mokun.desktop";

/// Key read by the availability probe; never written.
const PROBE_KEY: &str = "__mokun_store_probe__";

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum CredentialError {
    #[error("credential store unavailable")]
    Unavailable,
    #[error("credential store error: {0}")]
    Store(String),
}

/// Which backend is actually in use.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CredentialBackend {
    Keyring,
    MemoryOnly,
}

/// The persistent OS store behind the adapter.
pub trait OsSecretStore: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>, CredentialError>;
    fn set(&self, key: &str, value: &str) -> Result<(), CredentialError>;
    fn clear(&self, key: &str) -> Result<(), CredentialError>;
}

struct Keyring;

/// Keyring service of the app's former name, Codiq. Removed before the public launch.
const CODIQ_SERVICE: &str = "ai.codiq.desktop";

impl Keyring {
    /// A key the old app stored, copied under Mokun's service on first read; the old
    /// entry stays. Any failure reads as "not stored", as before the takeover existed.
    fn take_over_codiq(&self, key: &str) -> Option<String> {
        if key == PROBE_KEY {
            return None;
        }
        let value = keyring::Entry::new(CODIQ_SERVICE, key)
            .ok()?
            .get_password()
            .ok()?;
        if let Err(error) = self.set(key, &value) {
            eprintln!("[credentials] could not copy the Codiq key {key}: {error}");
        }
        Some(value)
    }
}

impl OsSecretStore for Keyring {
    fn get(&self, key: &str) -> Result<Option<String>, CredentialError> {
        let entry = keyring::Entry::new(SERVICE, key).map_err(map_keyring_error)?;
        match entry.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(self.take_over_codiq(key)),
            Err(error) => Err(map_keyring_error(error)),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), CredentialError> {
        keyring::Entry::new(SERVICE, key)
            .map_err(map_keyring_error)?
            .set_password(value)
            .map_err(map_keyring_error)
    }

    fn clear(&self, key: &str) -> Result<(), CredentialError> {
        let entry = keyring::Entry::new(SERVICE, key).map_err(map_keyring_error)?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(map_keyring_error(error)),
        }
    }
}

pub struct CredentialStore {
    os: Option<Box<dyn OsSecretStore>>,
    /// Memory-only backend, plus values saved while the OS store was unavailable.
    memory: Mutex<HashMap<String, String>>,
}

impl Default for CredentialStore {
    fn default() -> Self {
        Self::new()
    }
}

impl CredentialStore {
    /// Keystore is opt-out via `MOKUN_MEMORY_CREDENTIALS=1` (tests, hardened
    /// environments) and otherwise uses the OS store.
    pub fn new() -> Self {
        let forced_memory = std::env::var("MOKUN_MEMORY_CREDENTIALS")
            .map(|value| value == "1")
            .unwrap_or(false);
        if forced_memory {
            Self::memory_only()
        } else {
            Self::with_os_store(Box::new(Keyring))
        }
    }

    /// Explicit non-persistent backend. Used by tests and by hardened
    /// environments that opt out of the OS store.
    pub fn memory_only() -> Self {
        Self {
            os: None,
            memory: Mutex::new(HashMap::new()),
        }
    }

    pub fn with_os_store(os: Box<dyn OsSecretStore>) -> Self {
        Self {
            os: Some(os),
            memory: Mutex::new(HashMap::new()),
        }
    }

    pub fn backend(&self) -> CredentialBackend {
        if self.os.is_some() {
            CredentialBackend::Keyring
        } else {
            CredentialBackend::MemoryOnly
        }
    }

    fn memory(&self) -> std::sync::MutexGuard<'_, HashMap<String, String>> {
        self.memory.lock().expect("credential memory lock")
    }

    /// Whether values survive process restart: the OS store answers a probe
    /// read and no value is held only in memory. Callers surface this
    /// honestly instead of pretending credentials were saved. May block on
    /// the OS store.
    pub fn is_persistent(&self) -> bool {
        let Some(os) = &self.os else {
            return false;
        };
        self.memory().is_empty() && os.get(PROBE_KEY).is_ok()
    }

    /// Read a credential value. `Ok(None)` means absent (never set or cleared);
    /// this is distinct from an unavailable store (`Err`).
    pub fn get(&self, key: &str) -> Result<Option<String>, CredentialError> {
        if let Some(value) = self.memory().get(key) {
            return Ok(Some(value.clone()));
        }
        match &self.os {
            Some(os) => os.get(key),
            None => Ok(None),
        }
    }

    pub fn set(&self, key: &str, value: &str) -> Result<(), CredentialError> {
        let Some(os) = &self.os else {
            self.memory().insert(key.to_owned(), value.to_owned());
            return Ok(());
        };
        match os.set(key, value) {
            Ok(()) => {
                self.memory().remove(key);
                Ok(())
            }
            Err(CredentialError::Unavailable) => {
                self.memory().insert(key.to_owned(), value.to_owned());
                Ok(())
            }
            Err(error) => Err(error),
        }
    }

    /// Remove a credential. Clearing an absent key succeeds (idempotent).
    pub fn clear(&self, key: &str) -> Result<(), CredentialError> {
        let held_in_memory = self.memory().remove(key).is_some();
        let Some(os) = &self.os else {
            return Ok(());
        };
        match os.clear(key) {
            Err(CredentialError::Unavailable) if held_in_memory => Ok(()),
            other => other,
        }
    }

    /// Presence check for UI status — never returns the value itself.
    pub fn contains(&self, key: &str) -> bool {
        matches!(self.get(key), Ok(Some(_)))
    }
}

fn map_keyring_error(error: keyring::Error) -> CredentialError {
    match error {
        keyring::Error::NoStorageAccess(_) | keyring::Error::PlatformFailure(_) => {
            CredentialError::Unavailable
        }
        other => CredentialError::Store(other.to_string()),
    }
}
