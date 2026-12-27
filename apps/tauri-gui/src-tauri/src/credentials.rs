//! OS-backed credential storage adapter.
//!
//! Credentials are supplied to the runtime as settings payloads and are never
//! persisted to plaintext disk, renderer storage, or logs. When the OS store
//! is unavailable (for example Linux without a Secret Service), a `set` seals
//! the value into `credentials-local.json` if the user agreed to local sealing
//! (`credentials_local.rs`), else holds it in memory for the process lifetime:
//! `is_persistent` turns false while any such entry exists or nothing stores.
//! `home` says where a key entered now would be kept.

use std::collections::HashMap;
use std::sync::Mutex;

use crate::credentials_local::LocalSeal;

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

/// Where a key entered now is kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CredentialHome {
    /// The OS key store.
    Os,
    /// The sealed file (`credentials_local.rs`).
    File,
    /// This process only.
    Memory,
}

/// The persistent OS store behind the adapter.
pub trait OsSecretStore: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>, CredentialError>;
    fn set(&self, key: &str, value: &str) -> Result<(), CredentialError>;
    fn clear(&self, key: &str) -> Result<(), CredentialError>;
}

struct Keyring;

impl OsSecretStore for Keyring {
    fn get(&self, key: &str) -> Result<Option<String>, CredentialError> {
        let entry = keyring::Entry::new(SERVICE, key).map_err(map_keyring_error)?;
        match entry.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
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
    /// Sealed fallback for an unavailable OS store; used only with the user's consent.
    local: Option<LocalSeal>,
    /// Memory-only backend, plus values saved while the OS store was unavailable.
    memory: Mutex<HashMap<String, String>>,
    /// Held over a whole `set` or `clear`: the sealed fallback is read, changed and
    /// rewritten as one file.
    writing: Mutex<()>,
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
            let store = Self::with_os_store(Box::new(Keyring));
            match crate::companion::current_config_dir() {
                Ok(dir) => store.with_local_seal(LocalSeal::new(dir)),
                Err(_) => store,
            }
        }
    }

    /// Explicit non-persistent backend. Used by tests and by hardened
    /// environments that opt out of the OS store.
    pub fn memory_only() -> Self {
        Self {
            os: None,
            local: None,
            memory: Mutex::new(HashMap::new()),
            writing: Mutex::new(()),
        }
    }

    pub fn with_os_store(os: Box<dyn OsSecretStore>) -> Self {
        Self {
            os: Some(os),
            local: None,
            memory: Mutex::new(HashMap::new()),
            writing: Mutex::new(()),
        }
    }

    pub fn with_local_seal(mut self, local: LocalSeal) -> Self {
        self.local = Some(local);
        self
    }

    /// The sealed fallback, when the user agreed to it.
    fn consented_seal(&self) -> Option<&LocalSeal> {
        self.local.as_ref().filter(|seal| seal.allowed())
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

    fn writing(&self) -> std::sync::MutexGuard<'_, ()> {
        self.writing
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Where a key entered now is kept: the OS store when it answers a probe read, else the
    /// sealed file when the user agreed to it. May block on the OS store.
    pub fn home(&self) -> CredentialHome {
        let Some(os) = &self.os else {
            return CredentialHome::Memory;
        };
        if os.get(PROBE_KEY).is_ok() {
            CredentialHome::Os
        } else if self.consented_seal().is_some() {
            CredentialHome::File
        } else {
            CredentialHome::Memory
        }
    }

    /// Whether values survive process restart, given `home`: it is not memory and no value is
    /// held only there. Callers surface this honestly instead of pretending credentials were
    /// saved.
    pub fn survives_restart(&self, home: CredentialHome) -> bool {
        home != CredentialHome::Memory && self.memory().is_empty()
    }

    pub fn is_persistent(&self) -> bool {
        self.survives_restart(self.home())
    }

    /// Read a credential value. `Ok(None)` means absent (never set or cleared);
    /// this is distinct from an unavailable store (`Err`).
    pub fn get(&self, key: &str) -> Result<Option<String>, CredentialError> {
        if let Some(value) = self.memory().get(key) {
            return Ok(Some(value.clone()));
        }
        match &self.os {
            Some(os) => match os.get(key) {
                Err(CredentialError::Unavailable) => self.sealed_get(key),
                other => other,
            },
            None => Ok(None),
        }
    }

    fn sealed_get(&self, key: &str) -> Result<Option<String>, CredentialError> {
        match self.consented_seal() {
            Some(seal) => Ok(seal.load()?.remove(key)),
            None => Err(CredentialError::Unavailable),
        }
    }

    /// Seal `value` (or drop `key` when `None`); `false` when there is no consent to do so.
    fn sealed_put(&self, key: &str, value: Option<&str>) -> Result<bool, CredentialError> {
        let Some(seal) = self.consented_seal() else {
            return Ok(false);
        };
        let mut values = seal.load()?;
        match value {
            Some(value) => values.insert(key.to_owned(), value.to_owned()),
            None => values.remove(key),
        };
        seal.store(&values)?;
        Ok(true)
    }

    pub fn set(&self, key: &str, value: &str) -> Result<(), CredentialError> {
        let _writing = self.writing();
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
                // A sealed file that cannot be written leaves the value in memory.
                if !matches!(self.sealed_put(key, Some(value)), Ok(true)) {
                    self.memory().insert(key.to_owned(), value.to_owned());
                }
                Ok(())
            }
            Err(error) => Err(error),
        }
    }

    /// Remove a credential. Clearing an absent key succeeds (idempotent).
    pub fn clear(&self, key: &str) -> Result<(), CredentialError> {
        let _writing = self.writing();
        let held_in_memory = self.memory().remove(key).is_some();
        let Some(os) = &self.os else {
            return Ok(());
        };
        match os.clear(key) {
            Err(CredentialError::Unavailable) => match self.sealed_put(key, None) {
                Ok(true) => Ok(()),
                _ if held_in_memory => Ok(()),
                _ => Err(CredentialError::Unavailable),
            },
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
