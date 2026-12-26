use super::companion::*;
use super::companion_admin::{
    fingerprint_of, parse_allow_code_chats, parse_devices, parse_pairing, pem_to_der,
    stored_fingerprint, PairingOffer,
};
use super::sidecar::{
    launch_spec, CompanionBind, RuntimeRole, SidecarPaths, COMPANION_SCRUBBED_ENV,
};
use std::ffi::OsString;
use std::fs;
use std::net::Ipv4Addr;
use std::path::{Path, PathBuf};

fn temp_dir(label: &str) -> PathBuf {
    let dir =
        std::env::temp_dir().join(format!("mokun-companion-{label}-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

fn paths() -> SidecarPaths {
    SidecarPaths {
        node_executable: PathBuf::from("/bundle/runtime/node"),
        cli_entry: PathBuf::from("/bundle/runtime/host-dist/bin.js"),
        bundle_root: PathBuf::from("/bundle/runtime"),
        node_modules: Some(PathBuf::from("/bundle/runtime/node_modules")),
        resources: None,
    }
}

fn args(spec: &super::sidecar::LaunchSpec) -> Vec<String> {
    spec.args
        .iter()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect()
}

#[test]
fn companion_launch_mirrors_the_swift_argv_and_pins_bind_and_floor() {
    let spec = launch_spec(
        &paths(),
        Path::new("/data/Chat Workspace"),
        8790,
        &RuntimeRole::Companion {
            bind: CompanionBind::Loopback,
        },
        42,
        Some(Path::new("/cache/node-compile-cache")),
        None,
    );
    assert_eq!(
        args(&spec),
        [
            "/bundle/runtime/host-dist/bin.js",
            "gui",
            "run",
            "--companion",
            "--workspace",
            "/data/Chat Workspace",
            "--port",
            "8790"
        ]
    );
    let env = |key: &str| spec.env_value(key).cloned();
    assert_eq!(env("MOKUN_COMPANION"), Some(OsString::from("1")));
    assert_eq!(
        env("MOKUN_COMPANION_BIND"),
        Some(OsString::from("127.0.0.1"))
    );
    assert_eq!(
        env("MOKUN_OS_SHELL_SANDBOX_FLOOR"),
        Some(OsString::from("require"))
    );
    assert_eq!(env("MOKUN_PARENT_PID"), Some(OsString::from("42")));
    assert_eq!(
        env("MOKUN_FORCE_FILE_BACKED_SHELL"),
        Some(OsString::from("1"))
    );
    assert_eq!(
        env("NODE_COMPILE_CACHE"),
        Some(OsString::from("/cache/node-compile-cache"))
    );
    assert_eq!(env("MOKUN_GUI_MODE"), None);
    for key in COMPANION_SCRUBBED_ENV {
        assert!(spec.env_remove.contains(key), "{key} must be scrubbed");
        assert!(env(key).is_none(), "{key} must not be set");
    }
}

#[test]
fn network_bind_is_only_the_explicit_all_interfaces_role() {
    let spec = launch_spec(
        &paths(),
        Path::new("/w"),
        9000,
        &RuntimeRole::Companion {
            bind: CompanionBind::AllInterfaces,
        },
        1,
        None,
        None,
    );
    assert_eq!(
        spec.env_value("MOKUN_COMPANION_BIND"),
        Some(&OsString::from("0.0.0.0"))
    );
    assert!(spec.env_value("NODE_COMPILE_CACHE").is_none());
    assert_eq!(CompanionPrefs::default().bind(), CompanionBind::Loopback);
    let opted_in = CompanionPrefs {
        allow_network: true,
        ..CompanionPrefs::default()
    };
    assert_eq!(opted_in.bind(), CompanionBind::AllInterfaces);
}

#[test]
fn desktop_launch_has_no_companion_flags() {
    let spec = launch_spec(
        &paths(),
        Path::new("/w"),
        0,
        &RuntimeRole::Desktop {
            surface_mode: "chat".to_owned(),
        },
        7,
        Some(Path::new("/cache/node-compile-cache")),
        None,
    );
    assert_eq!(
        args(&spec),
        [
            "/bundle/runtime/host-dist/bin.js",
            "gui",
            "run",
            "--workspace",
            "/w",
            "--port",
            "0"
        ]
    );
    assert_eq!(
        spec.env_value("MOKUN_GUI_MODE"),
        Some(&OsString::from("chat"))
    );
    assert_eq!(
        spec.env_value("MOKUN_OS_SHELL_SANDBOX_FLOOR"),
        Some(&OsString::from("require"))
    );
    // The shell hands a desktop runtime its provider keys after start (`key_seed`).
    assert_eq!(
        spec.env_value(crate::key_seed::KEYS_FROM_HOST_ENV),
        Some(&OsString::from("1"))
    );
    assert!(spec.env_value("MOKUN_COMPANION").is_none());
    assert!(spec.env_value("MOKUN_COMPANION_BIND").is_none());
    assert!(spec.env_remove.is_empty());
    assert_eq!(
        spec.env_value("NODE_PATH"),
        Some(&OsString::from("/bundle/runtime/node_modules"))
    );
    assert_eq!(
        spec.env_value("NODE_COMPILE_CACHE"),
        Some(&OsString::from("/cache/node-compile-cache"))
    );
}

#[test]
fn prefs_default_off_round_trip_and_reject_bad_ports() {
    let root = temp_dir("prefs");
    let defaults = load_prefs(&root);
    assert_eq!(defaults, CompanionPrefs::default());
    assert!(!defaults.enabled && !defaults.allow_network);
    assert_eq!(defaults.port, DEFAULT_PORT);

    let prefs = CompanionPrefs {
        enabled: true,
        port: 9100,
        allow_network: true,
    };
    save_prefs(&root, &prefs).unwrap();
    assert_eq!(load_prefs(&root), prefs);

    fs::write(root.join("companion.json"), r#"{"enabled":true,"port":80}"#).unwrap();
    let clamped = load_prefs(&root);
    assert_eq!(clamped.port, DEFAULT_PORT);
    assert!(!clamped.allow_network, "missing opt-in field stays off");

    assert!(validate_port(80).is_err());
    assert_eq!(validate_port(8790), Ok(8790));
    fs::remove_dir_all(root).ok();
}

#[test]
fn config_dir_matches_the_core_resolver() {
    let home = Path::new("/home/u");
    assert_eq!(
        runtime_config_dir("linux", home, None),
        PathBuf::from("/home/u/.config/mokun")
    );
    assert_eq!(
        runtime_config_dir("macos", home, None),
        PathBuf::from("/home/u/Library/Application Support/mokun")
    );
    assert_eq!(
        node_compile_cache_dir(&runtime_config_dir("macos", home, None)),
        PathBuf::from("/home/u/Library/Application Support/mokun/node-compile-cache")
    );
    assert_eq!(
        runtime_config_dir("windows", home, Some("C:/Users/u/AppData/Roaming")),
        PathBuf::from("C:/Users/u/AppData/Roaming/mokun")
    );
    assert_eq!(
        runtime_config_dir("windows", home, Some("  ")),
        PathBuf::from("/home/u/AppData/Roaming/mokun")
    );
}

#[test]
fn host_candidates_list_every_address_private_first_and_skip_loopback() {
    let addresses = [
        Ipv4Addr::new(127, 0, 0, 1),
        Ipv4Addr::new(169, 254, 3, 4),
        Ipv4Addr::new(100, 101, 1, 2),
        Ipv4Addr::new(172, 20, 0, 5),
        Ipv4Addr::new(192, 168, 1, 9),
        Ipv4Addr::new(172, 20, 0, 5),
    ];
    assert_eq!(
        host_candidates(&addresses, None),
        vec![
            ("LAN", Ipv4Addr::new(172, 20, 0, 5)),
            ("LAN", Ipv4Addr::new(192, 168, 1, 9)),
            ("Network", Ipv4Addr::new(100, 101, 1, 2))
        ]
    );
    assert!(host_candidates(&[Ipv4Addr::new(127, 0, 0, 1)], None).is_empty());
    assert_eq!(
        host_candidates(&[Ipv4Addr::new(172, 32, 0, 1)], None),
        vec![("Network", Ipv4Addr::new(172, 32, 0, 1))]
    );
}

/// A direct 10.x storage link listed before the Wi-Fi LAN must not become
/// the QR address: the default-route address leads.
#[test]
fn host_candidates_put_the_default_route_address_first() {
    let addresses = [
        Ipv4Addr::new(10, 10, 10, 1),
        Ipv4Addr::new(192, 168, 178, 137),
        Ipv4Addr::new(100, 79, 149, 98),
    ];
    let wifi = Ipv4Addr::new(192, 168, 178, 137);
    assert_eq!(
        host_candidates(&addresses, Some(wifi)),
        vec![
            ("LAN", wifi),
            ("LAN", Ipv4Addr::new(10, 10, 10, 1)),
            ("Network", Ipv4Addr::new(100, 79, 149, 98))
        ]
    );
    let tailnet = Ipv4Addr::new(100, 79, 149, 98);
    assert_eq!(
        host_candidates(&addresses, Some(tailnet))[0],
        ("Network", tailnet)
    );
}

#[test]
fn loopback_endpoint_is_this_computer_only() {
    let lan = [Ipv4Addr::new(192, 168, 1, 9)];
    let loopback = endpoints(CompanionBind::Loopback, 8790, &lan, None);
    assert_eq!(loopback.len(), 1);
    assert_eq!(loopback[0].url, "https://127.0.0.1:8790");
    let network = endpoints(CompanionBind::AllInterfaces, 8790, &lan, None);
    assert_eq!(network[0].label, "LAN");
    assert_eq!(network[0].url, "https://192.168.1.9:8790");
}

#[test]
fn pairing_link_becomes_a_scannable_qr_only_while_the_code_works() {
    let link = "mokun-companion://pair?url=https%3A%2F%2F192.168.1.9%3A8790&code=7Qm2xkP9&fp=ab12&exp=1900000000000";
    let offer = PairingOffer {
        link: link.to_owned(),
        expires_at: 1_900_000_000_000.0,
    };
    let status = pairing_status(&offer, 1_899_999_000_000.0).expect("valid code");
    assert_eq!(status.expires_at, 1_900_000_000_000.0);
    assert!(status.qr.size >= 21 + 4 * 3);
    assert!(
        status.qr.path.starts_with("M0 0h7v1h-7z"),
        "finder pattern first"
    );
    assert!(!status.qr.path.contains("NaN"));
    assert_eq!(pairing_status(&offer, 1_900_000_000_000.0), None);
}

#[test]
fn admin_pin_is_the_sha256_of_the_pem_body() {
    let pem = "-----BEGIN CERTIFICATE-----\naGVs\nbG8=\n-----END CERTIFICATE-----\n";
    let der = pem_to_der(pem).expect("decodes");
    assert_eq!(der, b"hello");
    assert_eq!(
        fingerprint_of(&der),
        "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
    );
    assert_eq!(pem_to_der("-----BEGIN-----\n!!!\n-----END-----"), None);
}

#[test]
fn stored_fingerprint_reads_the_runtime_certificate_file() {
    let dir = temp_dir("pin");
    assert_eq!(stored_fingerprint(&dir), None);
    let cert_dir = dir.join("secrets").join("companion");
    fs::create_dir_all(&cert_dir).unwrap();
    fs::write(
        cert_dir.join("tls-cert.pem"),
        "-----BEGIN CERTIFICATE-----\naGVsbG8=\n-----END CERTIFICATE-----\n",
    )
    .unwrap();
    assert_eq!(
        stored_fingerprint(&dir).as_deref(),
        Some("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824")
    );
}

#[test]
fn admin_answers_parse_devices_and_offers_and_skip_malformed_rows() {
    let devices = parse_devices(&serde_json::json!({
        "devices": [
            { "id": "d1", "name": "Anna's phone", "createdAt": 1000.0, "lastSeenAt": 2000.0 },
            { "id": "d2", "name": "Spare phone", "createdAt": 1500.0, "lastSeenAt": null },
            { "name": "no id" }
        ],
        "fingerprint": "ab12"
    }));
    assert_eq!(devices.len(), 2);
    assert_eq!(devices[0].last_seen_at, Some(2000.0));
    assert_eq!(devices[1].last_seen_at, None);
    let offer = parse_pairing(&serde_json::json!({
        "link": "mokun-companion://pair?code=x", "expiresAt": 5000.0, "fingerprint": "ab12"
    }))
    .expect("offer");
    assert_eq!(offer.expires_at, 5000.0);
    assert!(parse_pairing(&serde_json::json!({ "expiresAt": 1.0 })).is_none());
}

#[test]
fn audit_reader_keeps_newest_well_formed_events() {
    let lines = [
        r#"{"type":"ws_connect","remote":"::ffff:192.168.1.20","at":1000}"#,
        "not json",
        r#"{"type":"auth_fail","remote":"10.0.0.2","at":2000}"#,
        r#"{"type":"ws_disconnect","remote":"192.168.1.20","at":3000,"detail":"59s"}"#,
        r#"{"type":"lockout","at":4000}"#,
    ]
    .join("\n");
    let events = parse_audit(&lines, 2);
    assert_eq!(events.len(), 2);
    assert_eq!(events[0].kind, "ws_disconnect");
    assert_eq!(events[0].detail.as_deref(), Some("59s"));
    assert_eq!(events[1].kind, "auth_fail");
    let all = parse_audit(&lines, 8);
    assert_eq!(all.last().map(|e| e.remote.as_str()), Some("192.168.1.20"));
    let approval = parse_audit(
        r#"{"type":"approval","remote":"192.168.1.20","at":5000,"device":"Anna's phone","detail":"resolvePermission allowed"}"#,
        8,
    );
    assert_eq!(approval[0].device.as_deref(), Some("Anna's phone"));
}

#[test]
fn companion_commands_are_granted_to_the_main_webview_only() {
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let toml = fs::read_to_string(manifest.join("permissions/desktop.toml")).unwrap();
    let capability = fs::read_to_string(manifest.join("capabilities/default.json")).unwrap();
    for command in [
        "companion-status",
        "companion-set-enabled",
        "companion-set-port",
        "companion-set-network-access",
        "companion-new-pairing",
        "companion-revoke-device",
        "companion-revoke-all",
        "companion-pairing-link",
    ] {
        assert!(
            toml.contains(&format!("\"allow-{command}\"")),
            "{command} must be explicitly granted"
        );
    }
    let value: serde_json::Value = serde_json::from_str(&capability).unwrap();
    assert_eq!(value["windows"], serde_json::json!(["main"]));
}

/// The ordering rules are shared with the Mac client through
/// `contracts/companion-host-ranking.json`.
#[test]
fn host_candidates_follow_the_shared_ranking_contract() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../contracts/companion-host-ranking.json");
    let contract: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(path).expect("read contract"))
            .expect("parse contract");
    for case in contract["cases"].as_array().expect("cases") {
        let addresses: Vec<Ipv4Addr> = case["addresses"]
            .as_array()
            .expect("addresses")
            .iter()
            .map(|a| a.as_str().expect("address").parse().expect("ipv4"))
            .collect();
        let primary = case["primary"].as_str().map(|a| a.parse().expect("ipv4"));
        let expected: Vec<(String, String)> = case["expected"]
            .as_array()
            .expect("expected")
            .iter()
            .map(|e| {
                let label = match e["label"].as_str().expect("label") {
                    "lan" => "LAN",
                    _ => "Network",
                };
                (
                    label.to_owned(),
                    e["address"].as_str().expect("address").to_owned(),
                )
            })
            .collect();
        let actual: Vec<(String, String)> = host_candidates(&addresses, primary)
            .into_iter()
            .map(|(label, ip)| (label.to_owned(), ip.to_string()))
            .collect();
        assert_eq!(actual, expected, "{}", case["name"]);
    }
}

#[test]
fn launch_points_the_runtime_at_the_shared_log_folder() {
    let spec = launch_spec(
        &paths(),
        Path::new("/w"),
        0,
        &RuntimeRole::Desktop {
            surface_mode: "chat".into(),
        },
        1,
        None,
        Some(Path::new("/config/mokun/logs")),
    );
    assert_eq!(
        spec.env_value("MOKUN_LOG_DIR"),
        Some(&OsString::from("/config/mokun/logs"))
    );
}

#[test]
fn the_code_chat_switch_is_read_from_the_runtime_answer() {
    assert_eq!(
        parse_allow_code_chats(&serde_json::json!({ "allowCodeChats": false })),
        Ok(false)
    );
    assert!(parse_allow_code_chats(&serde_json::json!({ "allowCodeChats": "yes" })).is_err());
}
