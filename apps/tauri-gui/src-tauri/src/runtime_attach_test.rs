use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::*;

fn temp_dir() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("mokun-attach-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).expect("temp dir");
    dir
}

fn incumbent(port: u16) -> Incumbent {
    Incumbent {
        pid: 4711,
        port,
        instance_id: Some("rt-1".into()),
    }
}

fn refused(port: u16) -> Refusal {
    Refusal {
        code: RefusalCode::AlreadyRunning,
        incumbent: Some(incumbent(port)),
    }
}

fn write_lease(dir: &Path, name: &str, port: u16, instance: &str) {
    let lease = json!({
        "pid": 4711, "port": port, "authToken": "lease-token",
        "instanceId": instance, "buildHash": "bh"
    });
    std::fs::write(dir.join(name), lease.to_string()).expect("lease");
}

fn healthy() -> Value {
    json!({ "ok": true, "instanceId": "rt-1", "protocolVersion": 1, "sandboxFloor": "require" })
}

fn lease() -> Lease {
    Lease {
        pid: 4711,
        port: 5000,
        token: "lease-token".into(),
        instance_id: Some("rt-1".into()),
        build_hash: "bh".into(),
    }
}

/// Answers every request with `body`.
async fn health_server(body: Value) -> u16 {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let port = listener.local_addr().expect("address").port();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut request = [0u8; 2048];
            let _ = socket.read(&mut request).await;
            let text = body.to_string();
            let answer = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{text}",
                text.len()
            );
            let _ = socket.write_all(answer.as_bytes()).await;
        }
    });
    port
}

#[test]
fn a_healthy_confined_incumbent_of_this_protocol_is_joined() {
    let payload = judge(&lease(), &healthy()).expect("joined");
    assert_eq!(payload.port, 5000);
    assert_eq!(payload.token, "lease-token");
}

#[test]
fn another_protocol_and_a_missing_sandbox_floor_end_with_their_own_codes() {
    let mut newer = healthy();
    newer["protocolVersion"] = json!(2);
    let error = judge(&lease(), &newer).unwrap_err();
    assert!(error.to_string().starts_with("runtime_protocol_mismatch:"));

    let mut open = healthy();
    open.as_object_mut().unwrap().remove("sandboxFloor");
    let error = judge(&lease(), &open).unwrap_err();
    assert!(error.to_string().starts_with("runtime_sandbox_floor:"));
}

#[test]
fn a_replaced_or_unready_incumbent_is_worth_another_start() {
    let mut replaced = healthy();
    replaced["instanceId"] = json!("rt-2");
    assert!(matches!(
        judge(&lease(), &replaced),
        Err(AttachError::NotYet(_))
    ));
    assert!(matches!(
        judge(&lease(), &json!({ "ok": false })),
        Err(AttachError::NotYet(_))
    ));
}

#[test]
fn the_lease_is_found_by_mode_and_identity() {
    let dir = temp_dir();
    write_lease(&dir, "aaaa-chat.json", 5000, "rt-1");
    write_lease(&dir, "bbbb-code.json", 5000, "rt-old");
    assert_eq!(find_lease(&dir, "code", &incumbent(5000)), None);
    write_lease(&dir, "cccc-code.json", 5000, "rt-1");
    let found = find_lease(&dir, "code", &incumbent(5000)).expect("lease");
    assert_eq!(found, lease());
    std::fs::remove_dir_all(dir).ok();
}

#[tokio::test]
async fn a_refused_start_joins_the_incumbent_through_its_lease() {
    let port = health_server(healthy()).await;
    let dir = temp_dir();
    write_lease(&dir, "aaaa-code.json", port, "rt-1");
    let process = start_or_join(
        || async { Err(SidecarError::Refused(refused(port))) },
        &dir,
        "code",
    )
    .await
    .expect("joined");
    assert!(process.is_attached());
    assert_eq!(process.ownership(), "attached");
    assert_eq!(process.payload().token, "lease-token");
    std::fs::remove_dir_all(dir).ok();
}

#[tokio::test]
async fn an_incumbent_that_never_gets_ready_ends_after_a_bounded_number_of_starts() {
    let starts = AtomicU32::new(0);
    let error = start_or_join(
        || {
            starts.fetch_add(1, Ordering::SeqCst);
            async {
                Err(SidecarError::Refused(Refusal {
                    code: RefusalCode::Starting,
                    incumbent: None,
                }))
            }
        },
        Path::new("/nonexistent"),
        "code",
    )
    .await
    .err()
    .expect("gave up");
    assert_eq!(starts.load(Ordering::SeqCst), ATTEMPTS);
    assert!(error.to_string().starts_with("runtime_unreachable:"));
}

#[tokio::test]
async fn a_final_reason_is_not_retried_and_other_start_errors_pass_through() {
    let mut open = healthy();
    open["sandboxFloor"] = json!("prefer");
    let port = health_server(open).await;
    let dir = temp_dir();
    write_lease(&dir, "aaaa-code.json", port, "rt-1");
    let starts = AtomicU32::new(0);
    let error = start_or_join(
        || {
            starts.fetch_add(1, Ordering::SeqCst);
            async { Err(SidecarError::Refused(refused(port))) }
        },
        &dir,
        "code",
    )
    .await
    .err()
    .expect("refused");
    assert_eq!(starts.load(Ordering::SeqCst), 1);
    assert!(error.to_string().starts_with("runtime_sandbox_floor:"));

    let error = start_or_join(|| async { Err(SidecarError::EarlyExit) }, &dir, "code")
        .await
        .err()
        .expect("passed through");
    assert!(matches!(error, SidecarError::EarlyExit));
    std::fs::remove_dir_all(dir).ok();
}
