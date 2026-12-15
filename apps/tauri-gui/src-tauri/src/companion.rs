//! iOS companion listener owner (Swift `RuntimeManager.startCompanion` /
//! `SettingsView+Companion.swift` parity).
//!
//! The companion is a second, dedicated runtime process — `gui run
//! --companion` on the shared chat workspace — that serves HTTPS with a
//! pinned self-signed certificate, hashed per-device tokens and one-time
//! pairing codes, all owned by the runtime/CLI. This module starts/stops that
//! process, persists the native preferences (enabled, port, network opt-in),
//! asks its admin routes (`companion_admin.rs`) for pairing offers and the
//! device list, and projects display facts. The desktop window's own runtime
//! and its transport are never touched, so toggling the companion cannot
//! disturb the chat connection.
//!
//! Security: off by default; loopback bind unless the user explicitly opts in
//! to the runtime's all-interfaces pairing bind; bind env inherited from the
//! user's shell is scrubbed (`sidecar::COMPANION_SCRUBBED_ENV`). The renderer
//! gets the QR matrix of the current expiring code and the device list; the
//! per-start admin token never leaves this process.

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::net::Ipv4Addr;
use std::path::{Path, PathBuf};
use std::sync::Mutex as StdMutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;

use crate::companion_admin::{self, AdminTarget, PairedDevice, PairingOffer};
use crate::companion_answer::Answered;
use crate::recent_workspaces::{ensure_chat_workspace, mokun_data_root};
use crate::sidecar::{spawn_companion, CompanionBind, RuntimeProcess, SidecarEnv, SidecarPaths};

/// Swift `@AppStorage("companionPort")` default.
pub const DEFAULT_PORT: u16 = 8790;
/// Unprivileged ports only — a privileged bind fails on Linux and would need
/// elevation elsewhere.
pub const MIN_PORT: u16 = 1024;
const PREFS_FILE: &str = "companion.json";
/// Runtime-owned audit log in the global config dir (`gui-server.ts` audit
/// hook). The name must match the CLI.
pub const AUDIT_FILE: &str = "companion-audit.jsonl";
const AUDIT_LIMIT: usize = 8;
const AUDIT_TAIL_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CompanionPrefs {
    pub enabled: bool,
    pub port: u16,
    /// Explicit opt-in to the runtime's all-interfaces bind (hardening 7d).
    pub allow_network: bool,
}

impl Default for CompanionPrefs {
    fn default() -> Self {
        Self {
            enabled: false,
            port: DEFAULT_PORT,
            allow_network: false,
        }
    }
}

impl CompanionPrefs {
    pub fn bind(&self) -> CompanionBind {
        if self.allow_network {
            CompanionBind::AllInterfaces
        } else {
            CompanionBind::Loopback
        }
    }
}

pub fn validate_port(port: u16) -> Result<u16, String> {
    if port < MIN_PORT {
        return Err(format!("Choose a port between {MIN_PORT} and 65535."));
    }
    Ok(port)
}

pub fn load_prefs(data_root: &Path) -> CompanionPrefs {
    let mut prefs: CompanionPrefs = fs::read_to_string(data_root.join(PREFS_FILE))
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    if validate_port(prefs.port).is_err() {
        prefs.port = DEFAULT_PORT;
    }
    prefs
}

pub fn save_prefs(data_root: &Path, prefs: &CompanionPrefs) -> Result<(), String> {
    fs::create_dir_all(data_root).map_err(|error| error.to_string())?;
    let raw = serde_json::to_string_pretty(prefs).map_err(|error| error.to_string())?;
    fs::write(data_root.join(PREFS_FILE), raw).map_err(|error| error.to_string())
}

/// Directory Node uses for `NODE_COMPILE_CACHE`, under the runtime config root.
pub fn node_compile_cache_dir(config_dir: &Path) -> PathBuf {
    config_dir.join("node-compile-cache")
}

/// Rust mirror of `getGlobalConfigDir` (`packages/core/src/platform/path-utils.ts`)
/// — where the runtime keeps the companion audit log and certificate.
pub fn runtime_config_dir(os: &str, home: &Path, app_data: Option<&str>) -> PathBuf {
    match os {
        "windows" => match app_data.map(str::trim).filter(|value| !value.is_empty()) {
            Some(app_data) => PathBuf::from(app_data).join("mokun"),
            None => home.join("AppData").join("Roaming").join("mokun"),
        },
        "macos" => home
            .join("Library")
            .join("Application Support")
            .join("mokun"),
        _ => home.join(".config").join("mokun"),
    }
}

pub(crate) fn current_config_dir() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "home directory is unavailable".to_owned())?;
    let app_data = std::env::var("APPDATA").ok();
    Ok(runtime_config_dir(
        std::env::consts::OS,
        &home,
        app_data.as_deref(),
    ))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionEndpoint {
    pub label: String,
    pub url: String,
}

fn is_private_lan(ip: Ipv4Addr) -> bool {
    let [a, b, ..] = ip.octets();
    a == 10 || (a == 192 && b == 168) || (a == 172 && (16..=31).contains(&b))
}

/// Every usable address once (`contracts/companion-host-ranking.json`) — the
/// default-route address first (the QR code carries entry one, so it must be
/// the address the phone most likely shares), then the other private LAN
/// addresses, then the rest (VPN/tailnet), unbranded. Interface order alone
/// put a direct Ethernet link (e.g. a 10.x storage cable) ahead of the Wi-Fi LAN.
pub fn host_candidates(
    addresses: &[Ipv4Addr],
    primary: Option<Ipv4Addr>,
) -> Vec<(&'static str, Ipv4Addr)> {
    let mut usable: Vec<Ipv4Addr> = Vec::new();
    for ip in addresses.iter().copied() {
        if !ip.is_loopback() && !ip.is_unspecified() && !ip.is_link_local() && !usable.contains(&ip)
        {
            usable.push(ip);
        }
    }
    let head = usable.iter().copied().filter(|ip| Some(*ip) == primary);
    let lan = usable
        .iter()
        .copied()
        .filter(|ip| Some(*ip) != primary && is_private_lan(*ip));
    let other = usable
        .iter()
        .copied()
        .filter(|ip| Some(*ip) != primary && !is_private_lan(*ip));
    head.chain(lan)
        .chain(other)
        .map(|ip| (if is_private_lan(ip) { "LAN" } else { "Network" }, ip))
        .collect()
}

/// Local IPv4 address the OS picks for outbound traffic. `connect` on a UDP
/// socket only selects the route — no packet is sent. `None` when offline.
fn default_route_ipv4() -> Option<Ipv4Addr> {
    let socket = std::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(1, 1, 1, 1), 53)).ok()?;
    match socket.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(ip) if !ip.is_unspecified() => Some(ip),
        _ => None,
    }
}

fn interface_ipv4s() -> Vec<Ipv4Addr> {
    if_addrs::get_if_addrs()
        .map(|interfaces| {
            interfaces
                .into_iter()
                .filter_map(|interface| match interface.ip() {
                    std::net::IpAddr::V4(ip) => Some(ip),
                    std::net::IpAddr::V6(_) => None,
                })
                .collect()
        })
        .unwrap_or_default()
}

pub fn endpoints(
    bind: CompanionBind,
    port: u16,
    addresses: &[Ipv4Addr],
    primary: Option<Ipv4Addr>,
) -> Vec<CompanionEndpoint> {
    match bind {
        CompanionBind::Loopback => vec![CompanionEndpoint {
            label: "This computer".to_owned(),
            url: format!("https://127.0.0.1:{port}"),
        }],
        CompanionBind::AllInterfaces => host_candidates(addresses, primary)
            .into_iter()
            .map(|(label, ip)| CompanionEndpoint {
                label: label.to_owned(),
                url: format!("https://{ip}:{port}"),
            })
            .collect(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingQr {
    /// Modules per side (no quiet zone).
    pub size: i32,
    /// SVG path of the dark modules in module units.
    pub path: String,
}

/// Error correction H like Swift, so the centered logo plate stays scannable.
pub fn pairing_qr(payload: &str) -> Option<PairingQr> {
    let qr = qrcodegen::QrCode::encode_text(payload, qrcodegen::QrCodeEcc::High).ok()?;
    let size = qr.size();
    let mut path = String::new();
    for y in 0..size {
        let mut x = 0;
        while x < size {
            if !qr.get_module(x, y) {
                x += 1;
                continue;
            }
            let start = x;
            while x < size && qr.get_module(x, y) {
                x += 1;
            }
            path.push_str(&format!("M{start} {y}h{}v1h-{}z", x - start, x - start));
        }
    }
    Some(PairingQr { size, path })
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEvent {
    pub kind: String,
    pub remote: String,
    pub at: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// The paired phone behind the event, when there is one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device: Option<String>,
}

/// Swift `readCompanionAudit`: last `limit` well-formed events, newest first.
pub fn parse_audit(lines: &str, limit: usize) -> Vec<AuditEvent> {
    let mut events: Vec<AuditEvent> = lines
        .lines()
        .filter_map(|line| {
            let value: serde_json::Value = serde_json::from_str(line).ok()?;
            Some(AuditEvent {
                kind: value.get("type")?.as_str()?.to_owned(),
                remote: value.get("remote")?.as_str()?.replace("::ffff:", ""),
                at: value.get("at")?.as_f64()?,
                detail: value
                    .get("detail")
                    .and_then(|d| d.as_str())
                    .map(str::to_owned),
                device: value
                    .get("device")
                    .and_then(|d| d.as_str())
                    .map(str::to_owned),
            })
        })
        .collect();
    let keep = events.len().saturating_sub(limit);
    events.drain(..keep);
    events.reverse();
    events
}

fn read_tail(path: &Path) -> String {
    let Ok(mut file) = fs::File::open(path) else {
        return String::new();
    };
    let len = file.metadata().map(|meta| meta.len()).unwrap_or(0);
    if len > AUDIT_TAIL_BYTES && file.seek(SeekFrom::Start(len - AUDIT_TAIL_BYTES)).is_err() {
        return String::new();
    }
    let mut bytes = Vec::new();
    let _ = file.take(AUDIT_TAIL_BYTES).read_to_end(&mut bytes);
    let text = String::from_utf8_lossy(&bytes).into_owned();
    // A mid-file seek lands inside a line; drop that fragment.
    if len > AUDIT_TAIL_BYTES {
        return text
            .split_once('\n')
            .map(|(_, rest)| rest.to_owned())
            .unwrap_or_default();
    }
    text
}

fn read_audit(config_dir: &Path) -> Vec<AuditEvent> {
    let current = config_dir.join(AUDIT_FILE);
    let rotated = config_dir.join(format!("{AUDIT_FILE}.1"));
    let joined = format!("{}\n{}", read_tail(&rotated), read_tail(&current));
    parse_audit(&joined, AUDIT_LIMIT)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    Stopped,
    Starting,
    Running,
}

#[derive(Debug, Default)]
struct Live {
    starting: bool,
    port: Option<u16>,
    bind: Option<CompanionBind>,
    /// Per-start admin token from the ready line; never leaves this process.
    token: Option<String>,
    pairing: Answered<Option<PairingOffer>>,
    devices: Answered<Vec<PairedDevice>>,
    /// What the runtime reported last; unknown until it answered (it allows them by default).
    allow_code_chats: Answered<Option<bool>>,
    error: Option<String>,
}

#[derive(Default)]
pub struct CompanionManager {
    /// Serializes start/stop; status only `try_lock`s it to reap an exit.
    process: Mutex<Option<RuntimeProcess>>,
    live: StdMutex<Live>,
    wake: crate::companion_wake::WakeLoop,
}

/// The current one-time code as the renderer draws it; the link itself only
/// crosses through `companion_pairing_link`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingStatus {
    pub qr: PairingQr,
    /// Unix ms; the code stops working at this instant.
    pub expires_at: f64,
}

fn now_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0.0, |elapsed| elapsed.as_secs_f64() * 1000.0)
}

/// The offer as a QR, only while its code still works.
pub fn pairing_status(offer: &PairingOffer, now: f64) -> Option<PairingStatus> {
    if offer.expires_at <= now {
        return None;
    }
    Some(PairingStatus {
        qr: pairing_qr(&offer.link)?,
        expires_at: offer.expires_at,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionStatus {
    pub enabled: bool,
    pub port: u16,
    pub allow_network: bool,
    pub phase: Phase,
    pub listening_port: Option<u16>,
    pub bind_host: Option<String>,
    pub endpoints: Vec<CompanionEndpoint>,
    pub pairing: Option<PairingStatus>,
    pub devices: Vec<PairedDevice>,
    pub allow_code_chats: bool,
    pub error: Option<String>,
    pub recent: Vec<AuditEvent>,
}

impl CompanionManager {
    fn live(&self) -> std::sync::MutexGuard<'_, Live> {
        self.live
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
    }

    /// Swift `terminationHandler`: an exit this owner did not request is
    /// surfaced as an error instead of a stale "running" row.
    fn reap_unexpected_exit(&self) {
        let Ok(mut guard) = self.process.try_lock() else {
            return;
        };
        let exited = guard.as_mut().and_then(RuntimeProcess::try_exit_code);
        if let Some(code) = exited {
            *guard = None;
            let mut live = self.live();
            let code = code.map_or_else(|| "signal".to_owned(), |c| c.to_string());
            *live = Live {
                error: Some(format!(
                    "Companion runtime exited unexpectedly (code {code})."
                )),
                ..Live::default()
            };
        }
    }

    pub fn status(&self, prefs: CompanionPrefs) -> CompanionStatus {
        self.reap_unexpected_exit();
        let live = self.live();
        let running = live.port.is_some() && live.token.is_some();
        let phase = if live.starting {
            Phase::Starting
        } else if running {
            Phase::Running
        } else {
            Phase::Stopped
        };
        let endpoints = match (running, live.port, live.bind) {
            (true, Some(port), Some(bind)) => {
                endpoints(bind, port, &interface_ipv4s(), default_route_ipv4())
            }
            _ => Vec::new(),
        };
        // A loopback URL is useless to a phone: no code for it.
        let pairing = live
            .pairing
            .get()
            .as_ref()
            .filter(|_| running && live.bind == Some(CompanionBind::AllInterfaces))
            .and_then(|offer| pairing_status(offer, now_ms()));
        CompanionStatus {
            enabled: prefs.enabled,
            port: prefs.port,
            allow_network: prefs.allow_network,
            phase,
            listening_port: live.port.filter(|_| running),
            bind_host: live
                .bind
                .filter(|_| running)
                .map(|bind| bind.host().to_owned()),
            endpoints,
            pairing,
            devices: if running {
                live.devices.get().clone()
            } else {
                Vec::new()
            },
            allow_code_chats: live.allow_code_chats.get().unwrap_or(true),
            error: live.error.clone(),
            recent: if running {
                current_config_dir()
                    .map(|dir| read_audit(&dir))
                    .unwrap_or_default()
            } else {
                Vec::new()
            },
        }
    }

    /// Where the admin routes live, while the listener runs.
    pub(crate) fn admin_session(&self) -> Result<(u16, String, String), String> {
        let (port, token) = {
            let live = self.live();
            match (live.port, live.token.clone()) {
                (Some(port), Some(token)) => (port, token),
                _ => return Err("The companion is not running.".to_owned()),
            }
        };
        let fingerprint = companion_admin::stored_fingerprint(&current_config_dir()?)
            .ok_or_else(|| "The companion certificate is not available yet.".to_owned())?;
        Ok((port, token, fingerprint))
    }

    pub async fn refresh_devices(&self) {
        let (devices_asked, code_chats_asked) = {
            let live = self.live();
            (live.devices.ask(), live.allow_code_chats.ask())
        };
        let Ok((port, token, fingerprint)) = self.admin_session() else {
            return;
        };
        let target = AdminTarget {
            port,
            token: &token,
            fingerprint: &fingerprint,
        };
        match companion_admin::list_devices(&target).await {
            Ok(devices) => self.live().devices.settle(devices_asked, devices),
            Err(error) => eprintln!("[companion] device list failed: {error}"),
        }
        match companion_admin::allow_code_chats(&target).await {
            Ok(allow) => {
                let mut live = self.live();
                live.allow_code_chats.settle(code_chats_asked, Some(allow));
            }
            Err(error) => eprintln!("[companion] code chat setting failed: {error}"),
        }
    }

    /// Sets "Allow code chats from the iPhone"; the shown value is the runtime's answer.
    pub async fn set_allow_code_chats(&self, allow: bool) -> Result<(), String> {
        let (port, token, fingerprint) = self.admin_session()?;
        let target = AdminTarget {
            port,
            token: &token,
            fingerprint: &fingerprint,
        };
        let held = companion_admin::set_allow_code_chats(&target, allow).await?;
        self.live()
            .allow_code_chats
            .change(|allow_code_chats| *allow_code_chats = Some(held));
        Ok(())
    }

    /// A fresh one-time code for the first address a phone can reach.
    pub async fn new_pairing(&self) -> Result<(), String> {
        let asked = self.live().pairing.supersede();
        let (port, token, fingerprint) = self.admin_session()?;
        let origin = {
            let live = self.live();
            match live.bind {
                Some(CompanionBind::AllInterfaces) => endpoints(
                    CompanionBind::AllInterfaces,
                    port,
                    &interface_ipv4s(),
                    default_route_ipv4(),
                )
                .into_iter()
                .next()
                .map(|endpoint| endpoint.url),
                _ => None,
            }
        }
        .ok_or_else(|| "No network address found to pair a phone.".to_owned())?;
        let target = AdminTarget {
            port,
            token: &token,
            fingerprint: &fingerprint,
        };
        let offer = companion_admin::new_pairing(&target, &origin).await?;
        self.live().pairing.settle(asked, Some(offer));
        Ok(())
    }

    /// Revokes one phone, or every listed phone when `id` is `None`.
    pub async fn revoke(&self, id: Option<&str>) -> Result<(), String> {
        let (port, token, fingerprint) = self.admin_session()?;
        let target = AdminTarget {
            port,
            token: &token,
            fingerprint: &fingerprint,
        };
        let ids: Vec<String> = match id {
            Some(id) => vec![id.to_owned()],
            None => companion_admin::list_devices(&target)
                .await?
                .into_iter()
                .map(|device| device.id)
                .collect(),
        };
        for id in ids {
            companion_admin::revoke_device(&target, &id).await?;
            self.forget_device(&id);
        }
        self.refresh_devices().await;
        Ok(())
    }

    fn forget_device(&self, id: &str) {
        self.live()
            .devices
            .change(|devices| devices.retain(|device| device.id != id));
    }

    pub fn pairing_link(&self) -> Result<String, String> {
        let live = self.live();
        live.pairing
            .get()
            .as_ref()
            .filter(|offer| offer.expires_at > now_ms())
            .map(|offer| offer.link.clone())
            .ok_or_else(|| "There is no valid pairing code.".to_owned())
    }

    /// Listening or still starting: a restart-style action (rotate, network
    /// scope) must bring the listener back in either phase.
    pub fn is_active(&self) -> bool {
        let live = self.live();
        live.starting || live.port.is_some()
    }

    pub async fn stop(&self) {
        self.wake.cancel();
        let mut guard = self.process.lock().await;
        if let Some(mut process) = guard.take() {
            process.stop().await;
        }
        let mut live = self.live();
        *live = Live::default();
    }

    pub async fn start(&self, app: &AppHandle, prefs: CompanionPrefs) {
        let mut guard = self.process.lock().await;
        if guard.is_some() {
            return;
        }
        *self.live() = Live {
            starting: true,
            ..Live::default()
        };
        let outcome = spawn_for(app, prefs).await;
        let mut live = self.live();
        *live = match outcome {
            Ok(process) => {
                let payload = process.payload().clone();
                *guard = Some(process);
                self.wake.restart(app);
                Live {
                    port: Some(payload.port),
                    bind: Some(prefs.bind()),
                    token: Some(payload.token),
                    ..Live::default()
                }
            }
            Err(error) => {
                eprintln!("[companion] start failed: {error}");
                Live {
                    error: Some(error),
                    ..Live::default()
                }
            }
        };
    }
}

async fn spawn_for(app: &AppHandle, prefs: CompanionPrefs) -> Result<RuntimeProcess, String> {
    // Diagnostics only (TOCTOU is fine): a busy loopback port is the common
    // failure (another Mokun companion) and the runtime would just exit.
    // Probing loopback never triggers a firewall prompt for this shell.
    if let Err(error) = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, prefs.port)) {
        if error.kind() == std::io::ErrorKind::AddrInUse {
            return Err(format!(
                "Port {} is already in use on this computer. Choose another port or quit the app using it.",
                prefs.port
            ));
        }
    }
    let resource_dir = crate::install_layout::resource_dir(app)
        .map_err(|error| format!("resource directory unavailable: {error}"))?;
    let paths = SidecarPaths::resolve(&resource_dir, &SidecarEnv::from_process())
        .map_err(|error| error.to_string())?;
    // Shared generic chat workspace, like Swift (`ensureChatWorkspace`).
    let workspace = ensure_chat_workspace(&mokun_data_root()?)?;
    spawn_companion(&paths, &workspace, prefs.port, prefs.bind())
        .await
        .map_err(|error| format!("Failed to start companion: {error}"))
}

fn prefs_root() -> Result<PathBuf, String> {
    mokun_data_root()
}

/// Swift `MokunApp`: a persisted "Allow iOS companion" comes back on launch.
pub fn restore_on_launch(app: &AppHandle) {
    let Ok(root) = prefs_root() else { return };
    let prefs = load_prefs(&root);
    if !prefs.enabled {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let manager = app.state::<CompanionManager>();
        manager.start(&app, prefs).await;
    });
}

/// The status plus the phones paired right now (one loopback round trip).
#[tauri::command]
pub async fn companion_status(
    state: State<'_, CompanionManager>,
) -> Result<CompanionStatus, String> {
    state.refresh_devices().await;
    Ok(state.status(load_prefs(&prefs_root()?)))
}

#[tauri::command]
pub async fn companion_set_enabled(
    app: AppHandle,
    state: State<'_, CompanionManager>,
    enabled: bool,
) -> Result<CompanionStatus, String> {
    let root = prefs_root()?;
    let prefs = CompanionPrefs {
        enabled,
        ..load_prefs(&root)
    };
    save_prefs(&root, &prefs)?;
    if enabled {
        state.start(&app, prefs).await;
    } else {
        state.stop().await;
        crate::keep_alive::companion_stopped(&app).await;
    }
    Ok(state.status(prefs))
}

#[tauri::command]
pub async fn companion_set_port(
    state: State<'_, CompanionManager>,
    port: u16,
) -> Result<CompanionStatus, String> {
    let port = validate_port(port)?;
    if state.is_active() {
        return Err("Stop the companion before changing its port.".to_owned());
    }
    let root = prefs_root()?;
    let prefs = CompanionPrefs {
        port,
        ..load_prefs(&root)
    };
    save_prefs(&root, &prefs)?;
    Ok(state.status(prefs))
}

/// Toggle the runtime's all-interfaces bind; a running listener restarts so
/// the new scope takes effect immediately.
#[tauri::command]
pub async fn companion_set_network_access(
    app: AppHandle,
    state: State<'_, CompanionManager>,
    allow: bool,
) -> Result<CompanionStatus, String> {
    let root = prefs_root()?;
    let prefs = CompanionPrefs {
        allow_network: allow,
        ..load_prefs(&root)
    };
    save_prefs(&root, &prefs)?;
    if state.is_active() {
        state.stop().await;
        state.start(&app, prefs).await;
    }
    Ok(state.status(prefs))
}

/// Swift `newCompanionPairing`: a fresh one-time code replaces the shown one.
#[tauri::command]
pub async fn companion_new_pairing(
    state: State<'_, CompanionManager>,
) -> Result<CompanionStatus, String> {
    state.new_pairing().await?;
    Ok(state.status(load_prefs(&prefs_root()?)))
}

/// Swift `revokeCompanionDevice`: the phone is cut off at once.
#[tauri::command]
pub async fn companion_revoke_device(
    state: State<'_, CompanionManager>,
    id: String,
) -> Result<CompanionStatus, String> {
    state.revoke(Some(&id)).await?;
    Ok(state.status(load_prefs(&prefs_root()?)))
}

/// Swift `revokeAllCompanionDevices`.
#[tauri::command]
pub async fn companion_revoke_all(
    state: State<'_, CompanionManager>,
) -> Result<CompanionStatus, String> {
    state.revoke(None).await?;
    Ok(state.status(load_prefs(&prefs_root()?)))
}

/// "Allow code chats from the iPhone": a phone may open, continue and start code chats.
#[tauri::command]
pub async fn companion_set_allow_code_chats(
    state: State<'_, CompanionManager>,
    allow: bool,
) -> Result<CompanionStatus, String> {
    state.set_allow_code_chats(allow).await?;
    Ok(state.status(load_prefs(&prefs_root()?)))
}

/// The link of the current code for one explicit clipboard copy (Swift's
/// "Copy pairing link"); never part of the polled status.
#[tauri::command]
pub fn companion_pairing_link(state: State<'_, CompanionManager>) -> Result<String, String> {
    state.pairing_link()
}

#[cfg(test)]
mod phase_tests {
    use super::*;

    #[test]
    fn a_starting_companion_counts_as_active() {
        let manager = CompanionManager::default();
        assert!(!manager.is_active());
        *manager.live() = Live {
            starting: true,
            ..Live::default()
        };
        assert!(manager.is_active());
        assert!(manager.admin_session().is_err());
        *manager.live() = Live {
            port: Some(47813),
            token: Some("tok".to_owned()),
            ..Live::default()
        };
        assert!(manager.is_active());
    }

    fn phone(id: &str) -> PairedDevice {
        PairedDevice {
            id: id.to_owned(),
            name: format!("Phone {id}"),
            created_at: 1.0,
            last_seen_at: None,
        }
    }

    fn offer(link: &str) -> PairingOffer {
        PairingOffer {
            link: link.to_owned(),
            expires_at: 1.0,
        }
    }

    #[test]
    fn a_device_list_asked_for_before_a_revocation_is_dropped() {
        let manager = CompanionManager::default();
        let first = manager.live().devices.ask();
        manager
            .live()
            .devices
            .settle(first, vec![phone("a"), phone("b")]);

        let late = manager.live().devices.ask();
        manager.forget_device("a");
        manager
            .live()
            .devices
            .settle(late, vec![phone("a"), phone("b")]);
        assert_eq!(*manager.live().devices.get(), [phone("b")]);

        let fresh = manager.live().devices.ask();
        manager.live().devices.settle(fresh, vec![phone("c")]);
        assert_eq!(*manager.live().devices.get(), [phone("c")]);
    }

    #[test]
    fn only_the_newest_pairing_request_is_shown() {
        let manager = CompanionManager::default();
        let first = manager.live().pairing.supersede();
        let second = manager.live().pairing.supersede();
        manager.live().pairing.settle(second, Some(offer("new")));
        manager.live().pairing.settle(first, Some(offer("old")));
        assert_eq!(*manager.live().pairing.get(), Some(offer("new")));
    }

    #[test]
    fn answers_of_a_stopped_companion_never_reach_the_next_one() {
        let manager = CompanionManager::default();
        let (devices, pairing, code_chats) = {
            let mut live = manager.live();
            (
                live.devices.ask(),
                live.pairing.supersede(),
                live.allow_code_chats.ask(),
            )
        };
        *manager.live() = Live::default();
        let mut live = manager.live();
        live.devices.settle(devices, vec![phone("a")]);
        live.pairing.settle(pairing, Some(offer("old")));
        live.allow_code_chats.settle(code_chats, Some(false));
        assert!(live.devices.get().is_empty());
        assert_eq!(*live.pairing.get(), None);
        assert_eq!(*live.allow_code_chats.get(), None);
    }
}
