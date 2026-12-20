//! Local sealing for credentials when no OS store answers.
//!
//! With the user's consent (`secret-store-local-key-consent.json` in Mokun's
//! config dir, or `MOKUN_SECRET_STORE=file`) values are sealed with AES-256-GCM
//! into `<configDir>/credentials-local.json`. The key is derived on this machine
//! exactly as the runtime's local-key backend does (`os-secret-local.ts`):
//! HKDF-SHA256 over the machine id and user id, salted with the random
//! `local-seal-salt` file, `info` = the account name. The blob is the runtime's
//! `SealedBlob` (`sealed-json.ts`). Weaker than an OS store (the key material
//! sits beside the data) but never plaintext and useless off this machine.

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use aes_gcm::aead::{Aead, KeyInit, OsRng};
use aes_gcm::{AeadCore, Aes256Gcm, Key, Nonce};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use hkdf::Hkdf;
use serde::{Deserialize, Serialize};
use sha2::Sha256;

use crate::credentials::CredentialError;

pub const SEALED_FILE: &str = "credentials-local.json";
const CONSENT_FILE: &str = "secret-store-local-key-consent.json";
const SALT_FILE: &str = "local-seal-salt";
/// Account name of the derived key; the runtime's TypeScript side never reads this file.
const ACCOUNT: &str = "tauri-credentials";
const SALT_BYTES: usize = 32;
const TAG_BYTES: usize = 16;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SealedBlob {
    alg: String,
    key_account: String,
    iv: String,
    tag: String,
    data: String,
}

#[derive(Serialize, Deserialize)]
struct SealedFile {
    version: u8,
    sealed: SealedBlob,
}

/// The sealed fallback of one config dir.
pub struct LocalSeal {
    config_dir: PathBuf,
    machine_id: String,
    uid: String,
}

fn store_error(message: impl std::fmt::Display) -> CredentialError {
    CredentialError::Store(message.to_string())
}

#[cfg(target_os = "linux")]
fn machine_id() -> String {
    ["/etc/machine-id", "/var/lib/dbus/machine-id"]
        .iter()
        .find_map(|file| {
            fs::read_to_string(file)
                .ok()
                .map(|id| id.trim().to_owned())
                .filter(|id| !id.is_empty())
        })
        .unwrap_or_default()
}

#[cfg(not(target_os = "linux"))]
fn machine_id() -> String {
    String::new()
}

#[cfg(unix)]
fn user_id() -> String {
    // SAFETY: getuid has no preconditions and cannot fail.
    unsafe { libc::getuid() }.to_string()
}

#[cfg(not(unix))]
fn user_id() -> String {
    String::new()
}

fn write_owner_only(path: &Path, bytes: &[u8], create_new: bool) -> std::io::Result<()> {
    let mut options = fs::OpenOptions::new();
    options.write(true);
    if create_new {
        options.create_new(true);
    } else {
        options.create(true).truncate(true);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)?.write_all(bytes)
}

impl LocalSeal {
    pub fn new(config_dir: PathBuf) -> Self {
        Self {
            config_dir,
            machine_id: machine_id(),
            uid: user_id(),
        }
    }

    /// May secrets be sealed here: `MOKUN_SECRET_STORE=file`, or the user's recorded yes.
    pub fn allowed(&self) -> bool {
        let env = std::env::var("MOKUN_SECRET_STORE").unwrap_or_default();
        if env.trim().eq_ignore_ascii_case("file") {
            return true;
        }
        fs::read_to_string(self.config_dir.join(CONSENT_FILE))
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
            .and_then(|value| value.get("localKey").and_then(serde_json::Value::as_bool))
            .unwrap_or(false)
    }

    /// The per-user salt, created once; two processes starting together agree on one.
    fn salt(&self) -> Result<Vec<u8>, CredentialError> {
        let path = self.config_dir.join(SALT_FILE);
        if let Ok(salt) = fs::read(&path) {
            return Ok(salt);
        }
        fs::create_dir_all(&self.config_dir).map_err(store_error)?;
        let mut salt = [0_u8; SALT_BYTES];
        aes_gcm::aead::rand_core::RngCore::fill_bytes(&mut OsRng, &mut salt);
        // Losing the create race is fine: the winner's salt is read back below.
        let _ = write_owner_only(&path, &salt, true);
        fs::read(&path).map_err(store_error)
    }

    fn cipher(&self) -> Result<Aes256Gcm, CredentialError> {
        let ikm = format!("{}\n{}", self.machine_id, self.uid);
        let salt = self.salt()?;
        let mut key = [0_u8; 32];
        Hkdf::<Sha256>::new(Some(&salt), ikm.as_bytes())
            .expand(ACCOUNT.as_bytes(), &mut key)
            .map_err(store_error)?;
        Ok(Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key)))
    }

    /// Every sealed value; an absent file is empty, an unopenable one an error.
    pub fn load(&self) -> Result<HashMap<String, String>, CredentialError> {
        let text = match fs::read_to_string(self.config_dir.join(SEALED_FILE)) {
            Ok(text) => text,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(HashMap::new()),
            Err(error) => return Err(store_error(error)),
        };
        let file: SealedFile = serde_json::from_str(&text).map_err(store_error)?;
        let decode = |value: &str| BASE64.decode(value).map_err(store_error);
        let mut sealed = decode(&file.sealed.data)?;
        sealed.extend(decode(&file.sealed.tag)?);
        let iv = decode(&file.sealed.iv)?;
        if iv.len() != 12 {
            return Err(store_error("sealed credentials carry a malformed nonce"));
        }
        let plain = self
            .cipher()?
            .decrypt(Nonce::from_slice(&iv), sealed.as_slice())
            .map_err(|_| store_error("sealed credentials cannot be opened on this machine"))?;
        serde_json::from_slice(&plain).map_err(store_error)
    }

    /// Replace the sealed file; an empty map removes it.
    pub fn store(&self, values: &HashMap<String, String>) -> Result<(), CredentialError> {
        let path = self.config_dir.join(SEALED_FILE);
        if values.is_empty() {
            return match fs::remove_file(&path) {
                Ok(()) => Ok(()),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
                Err(error) => Err(store_error(error)),
            };
        }
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let plain = serde_json::to_vec(values).map_err(store_error)?;
        let mut sealed = self
            .cipher()?
            .encrypt(&nonce, plain.as_slice())
            .map_err(|_| store_error("sealing credentials failed"))?;
        let tag = sealed.split_off(sealed.len() - TAG_BYTES);
        let file = SealedFile {
            version: 1,
            sealed: SealedBlob {
                alg: "aes-256-gcm".to_owned(),
                key_account: ACCOUNT.to_owned(),
                iv: BASE64.encode(nonce),
                tag: BASE64.encode(tag),
                data: BASE64.encode(sealed),
            },
        };
        let tmp = path.with_extension("json.tmp");
        let text = serde_json::to_vec(&file).map_err(store_error)?;
        write_owner_only(&tmp, &text, false).map_err(store_error)?;
        fs::rename(&tmp, &path).map_err(store_error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seal_in(dir: &Path, machine: &str, uid: &str) -> LocalSeal {
        LocalSeal {
            config_dir: dir.to_path_buf(),
            machine_id: machine.to_owned(),
            uid: uid.to_owned(),
        }
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("mokun-local-seal-{name}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn seals_and_reads_back_without_plaintext_on_disk() {
        let dir = temp_dir("round-trip");
        let seal = seal_in(&dir, "machine-a", "1000");
        let mut values = HashMap::new();
        values.insert("openaiApiKey".to_owned(), "sk-synthetic".to_owned());
        seal.store(&values).expect("store");
        let raw = fs::read_to_string(dir.join(SEALED_FILE)).expect("file");
        assert!(!raw.contains("sk-synthetic"));
        assert_eq!(seal.load().expect("load"), values);
        assert!(seal_in(&dir, "machine-b", "1000").load().is_err());
        seal.store(&HashMap::new()).expect("empty");
        assert!(!dir.join(SEALED_FILE).exists());
        let _ = fs::remove_dir_all(dir);
    }

    #[cfg(unix)]
    #[test]
    fn sealed_file_and_salt_are_owner_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp_dir("modes");
        let seal = seal_in(&dir, "machine-a", "1000");
        let mut values = HashMap::new();
        values.insert("k".to_owned(), "v".to_owned());
        seal.store(&values).expect("store");
        for file in [SEALED_FILE, SALT_FILE] {
            let mode = fs::metadata(dir.join(file))
                .expect("meta")
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600, "{file}");
        }
        let _ = fs::remove_dir_all(dir);
    }

    /// Sealed by the runtime's `os-secret-local.ts` + `sealed-json.ts` with the
    /// salt bytes 0..32, machine id `machine-a`, uid `1000`.
    #[test]
    fn opens_what_the_runtime_sealed() {
        let dir = temp_dir("interop");
        let salt: Vec<u8> = (0..32).collect();
        fs::write(dir.join(SALT_FILE), salt).expect("salt");
        fs::write(
            dir.join(SEALED_FILE),
            r#"{"version":1,"sealed":{"alg":"aes-256-gcm","keyAccount":"tauri-credentials","iv":"tTxzGw1dWxBL9jOU","tag":"EIDWlGEcvh/bPUM6Q76MKw==","data":"z3KlpPdNzTIxq2SyoJ8b0I0j+kJ58HqXTKRDPZf/0Q=="}}"#,
        )
        .expect("sealed");
        let values = seal_in(&dir, "machine-a", "1000").load().expect("load");
        assert_eq!(
            values.get("openaiApiKey").map(String::as_str),
            Some("sk-synthetic")
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn consent_comes_from_the_recorded_answer() {
        let dir = temp_dir("consent");
        let seal = seal_in(&dir, "m", "1");
        let ambient = std::env::var("MOKUN_SECRET_STORE").is_ok();
        if !ambient {
            assert!(!seal.allowed());
            fs::write(dir.join(CONSENT_FILE), r#"{"localKey":false}"#).expect("consent");
            assert!(!seal.allowed());
            fs::write(
                dir.join(CONSENT_FILE),
                r#"{"localKey":true,"decidedAt":"x"}"#,
            )
            .expect("consent");
            assert!(seal.allowed());
        }
        let _ = fs::remove_dir_all(dir);
    }
}
