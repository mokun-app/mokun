use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use crate::key_seed::seed;

/// One HTTP request off the socket: its body parsed as JSON.
async fn read_request(socket: &mut tokio::net::TcpStream) -> (String, Value) {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        let read = socket.read(&mut chunk).await.expect("read");
        buffer.extend_from_slice(&chunk[..read]);
        let text = String::from_utf8_lossy(&buffer).to_string();
        if let Some(split) = text.find("\r\n\r\n") {
            let head = &text[..split];
            let length = head
                .lines()
                .find_map(|line| {
                    let (name, value) = line.split_once(':')?;
                    name.eq_ignore_ascii_case("content-length")
                        .then(|| value.trim().parse::<usize>().ok())
                        .flatten()
                })
                .unwrap_or(0);
            if buffer.len() >= split + 4 + length {
                let body = &buffer[split + 4..split + 4 + length];
                return (head.to_owned(), serde_json::from_slice(body).expect("json"));
            }
        }
        assert!(read > 0, "connection closed mid-request");
    }
}

async fn answer(socket: &mut tokio::net::TcpStream, body: Value) {
    let text = body.to_string();
    let response = format!(
        "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{text}",
        text.len()
    );
    socket.write_all(response.as_bytes()).await.expect("write");
}

/// A runtime that answers `getSettings` with `settings` and records the `updateSettings` params.
async fn fake_runtime(settings: Value) -> (u16, tokio::task::JoinHandle<(String, Value)>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let port = listener.local_addr().expect("addr").port();
    let handle = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.expect("accept");
        let (head, request) = read_request(&mut socket).await;
        assert_eq!(request["method"], "getSettings");
        answer(
            &mut socket,
            json!({ "id": request["id"], "result": settings }),
        )
        .await;
        let (mut socket, _) = listener.accept().await.expect("accept");
        let (_, request) = read_request(&mut socket).await;
        assert_eq!(request["method"], "updateSettings");
        answer(
            &mut socket,
            json!({ "id": request["id"], "result": { "success": true } }),
        )
        .await;
        (head, request["params"].clone())
    });
    (port, handle)
}

#[tokio::test]
async fn hands_the_stored_keys_to_a_started_runtime() {
    let (port, runtime) = fake_runtime(json!({
        "provider": "opencodego",
        "providerApiKeys": { "opencodego": "" }
    }))
    .await;
    let seeded = seed(port, "token-1", |mut params| async move {
        params["settings"]["providerApiKeys"]["opencodego"] = json!("sk-test-value");
        Some(params)
    })
    .await;
    assert!(seeded);
    let (head, params) = runtime.await.expect("runtime");
    assert!(head.to_ascii_lowercase().contains("x-mokun-token: token-1"));
    assert_eq!(params["settings"]["provider"], "opencodego");
    assert_eq!(
        params["settings"]["providerApiKeys"]["opencodego"],
        "sk-test-value"
    );
}

#[tokio::test]
async fn reports_a_runtime_that_does_not_answer() {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let port = listener.local_addr().expect("addr").port();
    drop(listener);
    assert!(!seed(port, "token-1", |params| async move { Some(params) }).await);
}
