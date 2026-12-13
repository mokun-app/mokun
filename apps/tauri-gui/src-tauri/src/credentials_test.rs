//! Credential tests exercise only the memory backend: the OS keychain must
//! never be mutated by a test run, and fixtures use synthetic values.

use super::credentials::*;

#[test]
fn memory_backend_round_trips_and_reports_non_persistence() {
    let store = CredentialStore::memory_only();
    assert_eq!(store.backend(), CredentialBackend::MemoryOnly);
    assert!(!store.is_persistent());
    assert_eq!(store.get("openaiApiKey"), Ok(None));
    store.set("openaiApiKey", "sk-synthetic").expect("set");
    assert_eq!(
        store.get("openaiApiKey"),
        Ok(Some("sk-synthetic".to_owned()))
    );
    assert!(store.contains("openaiApiKey"));
    store.clear("openaiApiKey").expect("clear");
    assert_eq!(store.get("openaiApiKey"), Ok(None));
    // Clearing an absent key is idempotent.
    store.clear("openaiApiKey").expect("clear twice");
}

#[test]
fn contains_is_false_for_absent_keys() {
    let store = CredentialStore::memory_only();
    assert!(!store.contains("never-set"));
}

#[test]
fn memory_backend_isolates_distinct_keys() {
    let store = CredentialStore::memory_only();
    store.set("a", "1").expect("set a");
    store.set("b", "2").expect("set b");
    store.clear("a").expect("clear a");
    assert_eq!(store.get("b"), Ok(Some("2".to_owned())));
    assert_eq!(store.get("a"), Ok(None));
}

/// Stand-in for an OS store that never answers (locked Secret Service).
struct LockedStore;

impl OsSecretStore for LockedStore {
    fn get(&self, _key: &str) -> Result<Option<String>, CredentialError> {
        Err(CredentialError::Unavailable)
    }
    fn set(&self, _key: &str, _value: &str) -> Result<(), CredentialError> {
        Err(CredentialError::Unavailable)
    }
    fn clear(&self, _key: &str) -> Result<(), CredentialError> {
        Err(CredentialError::Unavailable)
    }
}

/// Stand-in for a healthy OS store.
#[derive(Default)]
struct WorkingStore(std::sync::Mutex<std::collections::HashMap<String, String>>);

impl OsSecretStore for WorkingStore {
    fn get(&self, key: &str) -> Result<Option<String>, CredentialError> {
        Ok(self.0.lock().expect("lock").get(key).cloned())
    }
    fn set(&self, key: &str, value: &str) -> Result<(), CredentialError> {
        self.0
            .lock()
            .expect("lock")
            .insert(key.to_owned(), value.to_owned());
        Ok(())
    }
    fn clear(&self, key: &str) -> Result<(), CredentialError> {
        self.0.lock().expect("lock").remove(key);
        Ok(())
    }
}

#[test]
fn unavailable_os_store_is_reported_non_persistent() {
    let store = CredentialStore::with_os_store(Box::new(LockedStore));
    assert_eq!(store.backend(), CredentialBackend::Keyring);
    assert!(!store.is_persistent());
}

#[test]
fn working_os_store_is_persistent() {
    let store = CredentialStore::with_os_store(Box::new(WorkingStore::default()));
    assert!(store.is_persistent());
    store.set("anthropicApiKey", "sk-synthetic").expect("set");
    assert_eq!(
        store.get("anthropicApiKey"),
        Ok(Some("sk-synthetic".to_owned()))
    );
    assert!(store.is_persistent());
}

#[test]
fn set_falls_back_to_memory_when_the_os_store_is_unavailable() {
    let store = CredentialStore::with_os_store(Box::new(LockedStore));
    store.set("anthropicApiKey", "sk-synthetic").expect("set");
    assert_eq!(
        store.get("anthropicApiKey"),
        Ok(Some("sk-synthetic".to_owned()))
    );
    assert!(!store.is_persistent());
    store.clear("anthropicApiKey").expect("clear memory copy");
    assert_eq!(
        store.get("anthropicApiKey"),
        Err(CredentialError::Unavailable)
    );
    assert_eq!(
        store.clear("never-saved"),
        Err(CredentialError::Unavailable)
    );
}
