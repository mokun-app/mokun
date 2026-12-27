use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use crate::keep_alive_tray::{post_tray, tray_result};
use crate::key_seed;
use crate::runtime_connection::{ConnectionError, ConnectionManager, IpcRequest};
use crate::runtime_successor::{execute_on, is_ending_envelope, once_more};

const WAIT: Duration = Duration::from_millis(600);

fn ending() -> Value {
    json!({ "id": "unknown", "error": { "code": 503, "message": "This runtime is shutting down", "reason": "runtime_ending" } })
}

/// A runtime that answers every request with `status` and `body`, counting them.
async fn runtime(status: u16, body: Value) -> (u16, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let port = listener.local_addr().expect("address").port();
    let requests = Arc::new(AtomicUsize::new(0));
    let seen = requests.clone();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut received = Vec::new();
            let mut chunk = [0_u8; 4096];
            while let Ok(read) = socket.read(&mut chunk).await {
                received.extend_from_slice(&chunk[..read]);
                // Every request body here is one JSON object.
                if read == 0 || received.ends_with(b"}") {
                    break;
                }
            }
            seen.fetch_add(1, Ordering::SeqCst);
            let text = body.to_string();
            let answer = format!(
                "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}",
                text.len()
            );
            let _ = socket.write_all(answer.as_bytes()).await;
        }
    });
    (port, requests)
}

fn request() -> IpcRequest {
    IpcRequest {
        id: "tauri-test".to_owned(),
        method: "attach".to_owned(),
        session_id: None,
        params: Some(json!({})),
    }
}

async fn connected(ports: &[(&str, u16)]) -> ConnectionManager {
    let connections = ConnectionManager::new();
    for (id, port) in ports {
        connections.adopt_test_connection(id, *port).await;
    }
    connections
}

#[tokio::test]
async fn a_refused_request_is_sent_once_to_the_successor() {
    let (old, old_requests) = runtime(503, ending()).await;
    let (new, new_requests) = runtime(200, json!({ "id": "tauri-test", "result": 7 })).await;
    let connections = connected(&[("old", old), ("new", new)]).await;
    let mut id = "old".to_owned();
    let successor = || async { Some("new".to_owned()) };
    let answer = execute_on(&connections, &mut id, request(), successor, WAIT).await;
    assert_eq!(answer.expect("answered").result, Some(json!(7)));
    assert_eq!(id, "new");
    assert_eq!(old_requests.load(Ordering::SeqCst), 1);
    assert_eq!(new_requests.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn without_a_successor_the_refusal_is_the_answer() {
    let (old, old_requests) = runtime(503, ending()).await;
    let connections = connected(&[("old", old)]).await;
    let mut id = "old".to_owned();
    let answer = execute_on(&connections, &mut id, request(), || async { None }, WAIT).await;
    assert!(matches!(answer, Err(ConnectionError::Refused { .. })));
    assert_eq!(id, "old");
    assert_eq!(old_requests.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn a_successor_that_is_ending_too_gets_no_third_send() {
    let (old, old_requests) = runtime(503, ending()).await;
    let (new, new_requests) = runtime(503, ending()).await;
    let connections = connected(&[("old", old), ("new", new)]).await;
    let mut id = "old".to_owned();
    let successor = || async { Some("new".to_owned()) };
    let answer = execute_on(&connections, &mut id, request(), successor, WAIT).await;
    assert!(matches!(answer, Err(ConnectionError::Refused { .. })));
    assert_eq!(old_requests.load(Ordering::SeqCst), 1);
    assert_eq!(new_requests.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn another_refusal_is_not_sent_again() {
    let body = json!({ "id": "tauri-test", "error": { "code": 503, "message": "busy" } });
    let (old, old_requests) = runtime(503, body).await;
    let connections = connected(&[("old", old)]).await;
    let mut id = "old".to_owned();
    let successor = || async { Some("old".to_owned()) };
    let answer = execute_on(&connections, &mut id, request(), successor, WAIT).await;
    assert!(answer.is_err());
    assert_eq!(old_requests.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn a_tray_action_goes_to_the_successor_that_appears_later() {
    let (old, _) = runtime(503, ending()).await;
    let (new, new_requests) = runtime(200, json!({ "result": { "ok": true } })).await;
    let looked = AtomicUsize::new(0);
    let request = json!({ "id": "tray-status", "method": "runAgent" });
    let request = &request;
    let (_, envelope) = once_more(
        (old, "old".to_owned()),
        |endpoint| post_tray(endpoint, request, None),
        |answer| matches!(answer, Ok(Some(envelope)) if is_ending_envelope(envelope)),
        || {
            let late = looked.fetch_add(1, Ordering::SeqCst) > 0;
            async move { late.then(|| (new, "new".to_owned())) }
        },
        Duration::from_secs(5),
    )
    .await;
    let result = tray_result(envelope.expect("sent")).expect("no error");
    assert_eq!(result, Some(json!({ "ok": true })));
    assert_eq!(new_requests.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn an_ending_runtime_has_not_taken_the_keys() {
    let (port, requests) = runtime(503, ending()).await;
    let fill = |_method: &'static str, params: Value| async move { Some(params) };
    assert!(!key_seed::seed(port, "test-token", false, fill).await);
    assert_eq!(requests.load(Ordering::SeqCst), 1);
}
