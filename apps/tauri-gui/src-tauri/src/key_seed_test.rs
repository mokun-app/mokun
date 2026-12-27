use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use crate::credentials::CredentialStore;
use crate::key_seed::seed;
use crate::settings_secrets::inject_settings_secrets;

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

/// What the runtime answers one expected method with.
struct Step(&'static str, u16, Value);

fn ok(method: &'static str, result: Value) -> Step {
    Step(method, 200, json!({ "result": result }))
}

async fn answer_status(socket: &mut tokio::net::TcpStream, status: u16, body: Value) {
    let text = body.to_string();
    let response = format!(
        "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{text}",
        text.len()
    );
    socket.write_all(response.as_bytes()).await.expect("write");
}

/// A runtime that expects `steps` in order; the handle yields each request's head and params.
async fn fake_runtime(steps: Vec<Step>) -> (u16, tokio::task::JoinHandle<Vec<(String, Value)>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let port = listener.local_addr().expect("addr").port();
    let handle = tokio::spawn(async move {
        let mut seen = Vec::new();
        for Step(method, status, body) in steps {
            let (mut socket, _) = listener.accept().await.expect("accept");
            let (head, request) = read_request(&mut socket).await;
            assert_eq!(request["method"], method);
            answer_status(&mut socket, status, body).await;
            seen.push((head, request["params"].clone()));
        }
        seen
    });
    (port, handle)
}

/// The production fill over a keyring holding `keys`.
fn keyring(
    keys: &[(&str, &str)],
) -> impl Fn(&'static str, Value) -> std::future::Ready<Option<Value>> {
    let store = CredentialStore::memory_only();
    for (key, value) in keys {
        store.set(key, value).expect("set");
    }
    move |method, params| {
        std::future::ready(Some(inject_settings_secrets(method, Some(params), &store)))
    }
}

fn shared_settings() -> Value {
    json!({
        "provider": "opencodego",
        "anthropicApiKey": "",
        "openAiApiKey": "held-by-the-runtime",
        "exaApiKey": "",
        "providerApiKeys": { "opencodego": "", "unstored": "" },
        "customProviders": [{ "id": "alt", "name": "Alt", "apiKey": "" }]
    })
}

const KEYS: [(&str, &str); 4] = [
    ("anthropicApiKey", "sk-ant"),
    ("openAiApiKey", "sk-openai"),
    ("providerApiKey:opencodego", "sk-go"),
    ("customProvider:alt:apiKey", "sk-alt"),
];

/// What a hand-over over `shared_settings` writes: the lacking keys and no more.
fn lacking_keys() -> Value {
    json!({
        "anthropicApiKey": "sk-ant",
        "providerApiKeys": { "opencodego": "sk-go" },
        "customProviders": { "alt": { "apiKey": "sk-alt" } }
    })
}

#[tokio::test]
async fn a_started_runtime_gets_the_keys_as_a_patch_that_releases_its_submits() {
    let (port, runtime) = fake_runtime(vec![
        ok("getSettings", shared_settings()),
        ok("patchSettings", json!({ "success": true })),
    ])
    .await;
    assert!(seed(port, "token-1", false, keyring(&KEYS)).await);
    let seen = runtime.await.expect("runtime");
    assert!(seen[0]
        .0
        .to_ascii_lowercase()
        .contains("x-mokun-token: token-1"));
    assert_eq!(
        seen[1].1,
        json!({ "patch": lacking_keys(), "hostKeys": true })
    );
}

#[tokio::test]
async fn a_started_runtime_is_released_even_without_a_stored_key() {
    let (port, runtime) = fake_runtime(vec![
        ok("getSettings", shared_settings()),
        ok("patchSettings", json!({ "success": true })),
    ])
    .await;
    assert!(seed(port, "token-1", false, keyring(&[])).await);
    let seen = runtime.await.expect("runtime");
    assert_eq!(seen[1].1, json!({ "patch": {}, "hostKeys": true }));
}

#[tokio::test]
async fn an_attached_runtime_gets_only_the_keys_as_a_patch() {
    let (port, runtime) = fake_runtime(vec![
        ok("getSettings", shared_settings()),
        ok("patchSettings", json!({ "success": true })),
    ])
    .await;
    assert!(seed(port, "token-1", true, keyring(&KEYS)).await);
    let seen = runtime.await.expect("runtime");
    // A key the runtime holds, a slot's other fields and unstored keys are not written.
    assert_eq!(seen[1].1, json!({ "patch": lacking_keys() }));
}

#[tokio::test]
async fn an_attached_runtime_is_not_written_when_no_key_is_stored() {
    let (port, runtime) = fake_runtime(vec![ok("getSettings", shared_settings())]).await;
    assert!(seed(port, "token-1", true, keyring(&[])).await);
    assert_eq!(runtime.await.expect("runtime").len(), 1);
}

#[tokio::test]
async fn an_unlisted_default_slot_is_named_by_its_flat_field_only_with_an_address() {
    let settings = json!({ "customProviderBaseUrl": "http://localhost:1234/v1" });
    let (port, runtime) = fake_runtime(vec![
        ok("getSettings", settings),
        ok("patchSettings", json!({ "success": true })),
    ])
    .await;
    assert!(
        seed(
            port,
            "token-1",
            true,
            keyring(&[("customProviderApiKey", "sk-c")])
        )
        .await
    );
    let seen = runtime.await.expect("runtime");
    assert_eq!(
        seen[1].1,
        json!({ "patch": { "customProviderApiKey": "sk-c" } })
    );
}

#[tokio::test]
async fn a_runtime_without_the_patch_method_gets_the_whole_write() {
    for (attached, refusal) in [
        (
            true,
            json!({ "code": 404, "message": "Unknown action: patchSettings" }),
        ),
        (
            false,
            json!({ "code": 404, "message": "no such method", "reason": "unknown_action" }),
        ),
    ] {
        let (port, runtime) = fake_runtime(vec![
            ok("getSettings", shared_settings()),
            Step("patchSettings", 404, json!({ "error": refusal })),
            ok("updateSettings", json!({ "success": true })),
        ])
        .await;
        assert!(seed(port, "token-1", attached, keyring(&KEYS)).await);
        let seen = runtime.await.expect("runtime");
        assert_eq!(seen[2].1["settings"]["openAiApiKey"], "held-by-the-runtime");
    }
}

#[tokio::test]
async fn another_refusal_of_the_patch_is_not_answered_with_a_whole_write() {
    let refusal = json!({ "error": { "code": 400, "message": "bad patch" } });
    let (port, runtime) = fake_runtime(vec![
        ok("getSettings", shared_settings()),
        Step("patchSettings", 400, refusal),
    ])
    .await;
    assert!(!seed(port, "token-1", true, keyring(&KEYS)).await);
    assert_eq!(runtime.await.expect("runtime").len(), 2);
}

#[tokio::test]
async fn reports_a_runtime_that_does_not_answer() {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let port = listener.local_addr().expect("addr").port();
    drop(listener);
    assert!(!seed(port, "token-1", false, keyring(&[])).await);
}
