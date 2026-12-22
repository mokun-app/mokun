//! Client for the companion runtime's admin routes
//! (`/api/companion/{pairing,devices,devices/revoke,wake}`; owner
//! `packages/runtime/src/ipc/companion-access.ts`).
//!
//! The runtime serves HTTPS with a self-signed certificate that has no name to
//! verify, so trust is a pin: the SHA-256 of the DER certificate the runtime
//! keeps next to its device registry. The pin is checked on a token-free probe
//! before the per-start admin token is sent, and again on the answer.

use std::path::Path;
use std::time::Duration;

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

const CERT_FILE: &[&str] = &["secrets", "companion", "tls-cert.pem"];
/// Loopback round trips; a runtime that does not answer is treated as gone.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairedDevice {
    pub id: String,
    pub name: String,
    /// Unix ms.
    pub created_at: f64,
    /// Unix ms; absent until the phone first connects.
    pub last_seen_at: Option<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PairingOffer {
    pub link: String,
    /// Unix ms.
    pub expires_at: f64,
}

/// DER bytes of the first certificate in a PEM document.
pub fn pem_to_der(pem: &str) -> Option<Vec<u8>> {
    let body: String = pem
        .lines()
        .filter(|line| !line.starts_with("-----"))
        .map(str::trim)
        .collect();
    base64::engine::general_purpose::STANDARD.decode(body).ok()
}

pub fn fingerprint_of(der: &[u8]) -> String {
    Sha256::digest(der)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// Lowercase hex SHA-256 of the certificate the companion runtime serves.
pub fn stored_fingerprint(config_dir: &Path) -> Option<String> {
    let path = CERT_FILE
        .iter()
        .fold(config_dir.to_path_buf(), |dir, part| dir.join(part));
    let pem = std::fs::read_to_string(path).ok()?;
    pem_to_der(&pem).map(|der| fingerprint_of(&der))
}

pub fn parse_devices(value: &Value) -> Vec<PairedDevice> {
    value
        .get("devices")
        .and_then(Value::as_array)
        .map(|devices| {
            devices
                .iter()
                .filter_map(|entry| serde_json::from_value(entry.clone()).ok())
                .collect()
        })
        .unwrap_or_default()
}

pub fn parse_pairing(value: &Value) -> Option<PairingOffer> {
    Some(PairingOffer {
        link: value.get("link")?.as_str()?.to_owned(),
        expires_at: value.get("expiresAt")?.as_f64()?,
    })
}

/// One companion runtime this shell started: where it listens and the
/// per-start token only this process was given.
pub struct AdminTarget<'a> {
    pub port: u16,
    pub token: &'a str,
    pub fingerprint: &'a str,
}

fn pinned(response: &reqwest::Response, fingerprint: &str) -> Result<(), String> {
    let der = response
        .extensions()
        .get::<reqwest::tls::TlsInfo>()
        .and_then(|info| info.peer_certificate())
        .ok_or_else(|| "The companion did not present a certificate.".to_owned())?;
    if fingerprint_of(der) == fingerprint {
        Ok(())
    } else {
        Err("The companion's certificate does not match the pinned one.".to_owned())
    }
}

async fn call(target: &AdminTarget<'_>, route: &str, body: Option<Value>) -> Result<Value, String> {
    call_within(target, route, body, REQUEST_TIMEOUT).await
}

async fn call_within(
    target: &AdminTarget<'_>,
    route: &str,
    body: Option<Value>,
    timeout: Duration,
) -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .tls_info(true)
        .no_proxy()
        .timeout(timeout)
        .build()
        .map_err(|error| error.to_string())?;
    let url = format!("https://127.0.0.1:{}/api/companion/{route}", target.port);
    let probe = client
        .get(&url)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    pinned(&probe, target.fingerprint)?;
    let request = match body {
        Some(body) => client.post(&url).json(&body),
        None => client.get(&url),
    };
    let response = request
        .header("X-Mokun-Token", target.token)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    pinned(&response, target.fingerprint)?;
    if !response.status().is_success() {
        return Err(format!("The companion answered {}.", response.status()));
    }
    response.json().await.map_err(|error| error.to_string())
}

pub async fn list_devices(target: &AdminTarget<'_>) -> Result<Vec<PairedDevice>, String> {
    call(target, "devices", None)
        .await
        .map(|value| parse_devices(&value))
}

/// The "allow code chats from your phone" switch the companion runtime keeps.
pub async fn allow_code_chats(target: &AdminTarget<'_>) -> Result<bool, String> {
    let value = call(target, "settings", None).await?;
    parse_allow_code_chats(&value)
}

/// Sets the switch; the answer is the value the runtime now holds.
pub async fn set_allow_code_chats(target: &AdminTarget<'_>, allow: bool) -> Result<bool, String> {
    let value = call(target, "settings", Some(json!({ "allowCodeChats": allow }))).await?;
    parse_allow_code_chats(&value)
}

pub fn parse_allow_code_chats(value: &Value) -> Result<bool, String> {
    value
        .get("allowCodeChats")
        .and_then(Value::as_bool)
        .ok_or_else(|| "The companion sent no code chat setting.".to_owned())
}

/// A poll waits up to the runtime's 25 s cap; this leaves it room before the client gives up.
/// @provenance design
const WAKE_POLL_TIMEOUT: Duration = Duration::from_secs(40);

/// One long poll of the wake queue: the reply as it came (`{ "requests": [...] }`).
pub async fn poll_wake(target: &AdminTarget<'_>) -> Result<Value, String> {
    call_within(target, "wake", None, WAKE_POLL_TIMEOUT).await
}

pub async fn revoke_device(target: &AdminTarget<'_>, id: &str) -> Result<(), String> {
    call(target, "devices/revoke", Some(json!({ "id": id })))
        .await
        .map(|_| ())
}

/// A fresh one-time code wrapped in the link the QR carries; `url` is the
/// `https://host:port` origin a phone can reach.
pub async fn new_pairing(target: &AdminTarget<'_>, url: &str) -> Result<PairingOffer, String> {
    let value = call(target, "pairing", Some(json!({ "url": url }))).await?;
    parse_pairing(&value).ok_or_else(|| "The companion sent no pairing link.".to_owned())
}
