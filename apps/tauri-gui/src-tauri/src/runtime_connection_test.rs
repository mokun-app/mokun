use super::runtime_connection::*;
use serde_json::json;

#[test]
fn decodes_state_and_patch_frames_requiring_a_payload() {
    let state = decode_stream_event(
        "c",
        0,
        json!({"type":"state","data":{"runtimeInstanceId":"rt"}}),
    );
    assert_eq!(state.map(|event| event.kind), Some("state".to_owned()));
    // Payload-less state frames are ignored, not treated as a clear.
    assert!(decode_stream_event("c", 1, json!({"type":"state"})).is_none());
    assert!(decode_stream_event("c", 2, json!({"type":"statePatch"})).is_none());
}

#[test]
fn preserves_flat_notification_frames_and_ignores_unknown_types() {
    let error = decode_stream_event(
        "c",
        3,
        json!({"type":"runtimeError","category":"provider","message":"reset","timestamp":9}),
    )
    .expect("runtime error frame");
    assert_eq!(error.kind, "runtimeError");
    assert_eq!(error.delivery_index, 3);
    assert_eq!(
        error.data.get("message").and_then(|v| v.as_str()),
        Some("reset")
    );

    assert!(decode_stream_event("c", 4, json!({"type":"futureKind","data":{}})).is_none());
}

#[test]
fn moves_the_payload_out_of_the_frame_unchanged() {
    let snapshot = json!({"runtimeInstanceId":"rt","messages":[{"id":1},{"id":2}]});
    let state = decode_stream_event("c", 0, json!({"type":"state","data":snapshot.clone()}))
        .expect("state frame");
    assert_eq!(state.data, snapshot);
    // A null payload is still a payload for state frames.
    let patch =
        decode_stream_event("c", 1, json!({"type":"statePatch","data":null})).expect("patch frame");
    assert!(patch.data.is_null());
    // Notifications without `data` carry the whole frame.
    let flat = json!({"type":"sessionListUpdated","count":2});
    let list = decode_stream_event("c", 2, flat.clone()).expect("notification frame");
    assert_eq!(list.data, flat);
}

#[test]
fn carries_connection_id_and_monotonic_delivery_index() {
    let first = decode_stream_event("conn-1", 0, json!({"type":"stateListUpdated"})).is_none();
    assert!(first, "unknown type is dropped");
    let event = decode_stream_event("conn-1", 7, json!({"type":"sessionListUpdated"}))
        .expect("notification frame");
    assert_eq!(event.connection_id, "conn-1");
    assert_eq!(event.delivery_index, 7);
}

#[test]
fn websocket_request_carries_handshake_headers_and_token() {
    let request = build_websocket_request(42497, "secret-token", None, None).expect("request");
    assert_eq!(request.uri().to_string(), "ws://127.0.0.1:42497/");
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default()
            .to_ascii_lowercase()
    };
    // The mandatory WS handshake headers must be present (the missing-key bug).
    assert!(!request
        .headers()
        .get("sec-websocket-key")
        .unwrap()
        .to_str()
        .unwrap()
        .is_empty());
    assert_eq!(header("sec-websocket-version"), "13");
    assert!(header("connection").contains("upgrade"));
    assert!(header("upgrade").contains("websocket"));
    assert_eq!(header("x-mokun-token"), "secret-token");
    // No UI language → no header: the runtime answers in its base language.
    assert!(request.headers().get(UI_LOCALE_HEADER).is_none());
}

#[test]
fn websocket_request_carries_a_well_formed_ui_locale_only() {
    let request = build_websocket_request(1, "t", Some("zh-Hans"), None).expect("request");
    assert_eq!(
        request
            .headers()
            .get(UI_LOCALE_HEADER)
            .unwrap()
            .to_str()
            .unwrap(),
        "zh-Hans"
    );
    let smuggled =
        build_websocket_request(1, "t", Some("de\r\nX-Mokun-Token: x"), None).expect("request");
    assert!(smuggled.headers().get(UI_LOCALE_HEADER).is_none());
}

#[test]
fn websocket_request_carries_a_well_formed_time_zone_only() {
    use crate::host_time_zone::TIME_ZONE_HEADER;
    let request = build_websocket_request(1, "t", None, Some("Europe/Berlin")).expect("request");
    assert_eq!(
        request
            .headers()
            .get(TIME_ZONE_HEADER)
            .unwrap()
            .to_str()
            .unwrap(),
        "Europe/Berlin"
    );
    let smuggled =
        build_websocket_request(1, "t", None, Some("UTC\r\nX-Mokun-Token: x")).expect("request");
    assert!(smuggled.headers().get(TIME_ZONE_HEADER).is_none());
    let none = build_websocket_request(1, "t", None, None).expect("request");
    assert!(none.headers().get(TIME_ZONE_HEADER).is_none());
}

#[test]
fn ui_locale_header_accepts_bcp47_tags_only() {
    assert_eq!(ui_locale_header(Some(" de ")), Some("de"));
    assert_eq!(ui_locale_header(Some("zh-Hans")), Some("zh-Hans"));
    assert_eq!(ui_locale_header(Some("e")), None);
    assert_eq!(ui_locale_header(Some("de_DE")), None);
    assert_eq!(ui_locale_header(Some("-de")), None);
    assert_eq!(ui_locale_header(Some("")), None);
    assert_eq!(ui_locale_header(None), None);
}

#[test]
fn ipc_envelope_serializes_without_empty_optional_fields() {
    let request = IpcRequest {
        id: "1".into(),
        method: "cancel".into(),
        session_id: None,
        params: None,
    };
    let json = serde_json::to_value(&request).expect("serialize");
    assert_eq!(json, json!({"id":"1","method":"cancel"}));

    let scoped = IpcRequest {
        id: "2".into(),
        method: "sendMessage".into(),
        session_id: Some("chat-b".into()),
        params: Some(json!({"text":"hi"})),
    };
    let scoped_json = serde_json::to_value(&scoped).expect("serialize scoped");
    assert_eq!(
        scoped_json,
        json!({"id":"2","method":"sendMessage","params":{"text":"hi"},"sessionId":"chat-b"})
    );
    // The renderer envelope round-trips verbatim (the command deserializes it).
    let parsed: IpcRequest = serde_json::from_value(scoped_json).expect("deserialize scoped");
    assert_eq!(parsed, scoped);

    let response: IpcResponse =
        serde_json::from_value(json!({"id":"1","error":{"code":7,"message":"denied"}}))
            .expect("deserialize");
    assert_eq!(response.error.map(|error| error.code), Some(7));
    assert!(response.result.is_none());
}

#[test]
fn channel_frames_preserve_identity_and_structured_loss_reasons() {
    let event = RuntimeChannelMessage::event(RuntimeStreamEvent {
        connection_id: "conn-a".into(),
        delivery_index: 41,
        kind: "statePatch".into(),
        data: json!({"streamingText":"hello"}),
    });
    assert_eq!(
        serde_json::to_value(event).expect("event frame"),
        json!({
            "type":"event",
            "connectionId":"conn-a",
            "deliveryIndex":41,
            "kind":"statePatch",
            "data":{"streamingText":"hello"}
        })
    );

    let loss = RuntimeChannelMessage::loss(
        "conn-a",
        RuntimeTransportLossReason::RuntimeExit,
        Some("sidecar exited".into()),
    );
    assert_eq!(
        serde_json::to_value(loss).expect("loss frame"),
        json!({
            "type":"loss",
            "connectionId":"conn-a",
            "reason":"runtime-exit",
            "detail":"sidecar exited"
        })
    );
}

#[test]
fn session_ids_follow_the_runtime_id_shape() {
    for ok in ["s1", "chat-2024.v2_x", "A", &"a".repeat(128)] {
        assert!(validate_session_id(ok).is_ok(), "{ok}");
    }
    for bad in [
        "",
        "../admin",
        "a/b",
        "a?x=1",
        "a#f",
        "-lead",
        ".hidden",
        "sp ace",
        "ünï",
        "a%2fb",
        &"a".repeat(129),
    ] {
        assert!(validate_session_id(bad).is_err(), "{bad}");
    }
}

#[test]
fn failed_actions_keep_the_runtime_error_message() {
    assert_eq!(
        status_error_message(
            413,
            br#"{"error":{"code":413,"message":"Payload too large"}}"#
        ),
        "Payload too large (status 413)"
    );
    assert_eq!(
        status_error_message(401, br#"{"error":"Unauthorized"}"#),
        "Unauthorized (status 401)"
    );
    assert_eq!(
        status_error_message(502, b"<html>bad gateway</html>"),
        "unexpected status 502"
    );
    assert_eq!(
        status_error_message(500, br#"{"error":{"code":1}}"#),
        "unexpected status 500"
    );
}

#[test]
fn cancelling_an_action_that_is_not_in_flight_does_nothing() {
    let manager = ConnectionManager::new();
    assert!(!manager.cancel_action("tauri-never-sent"));
}

#[tokio::test]
async fn a_cancelled_action_answers_cancelled_and_leaves_nothing_in_flight() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let port = listener.local_addr().expect("addr").port();
    // A runtime that accepts the request and never answers it.
    tokio::spawn(async move {
        let (_socket, _) = listener.accept().await.expect("accept");
        tokio::time::sleep(std::time::Duration::from_secs(30)).await;
    });
    let manager = std::sync::Arc::new(ConnectionManager::new());
    manager.adopt_test_connection("c1", port).await;
    let request = IpcRequest {
        id: "req-1".to_owned(),
        method: "requestDesignAction".to_owned(),
        params: None,
        session_id: None,
    };
    let running = {
        let manager = manager.clone();
        tokio::spawn(async move { manager.execute("c1", request).await })
    };
    while !manager.cancel_action("req-1") {
        tokio::task::yield_now().await;
    }
    let error = running.await.expect("joined").expect_err("cancelled");
    assert!(matches!(error, ConnectionError::Cancelled));
    assert!(!manager.cancel_action("req-1"), "the action left the table");
}

#[test]
fn the_protocol_version_is_the_one_the_runtime_reports() {
    let contract: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../contracts/companion-protocol-version.json"
    ))
    .expect("contract parses");
    assert_eq!(
        contract["protocolVersion"].as_u64(),
        Some(u64::from(IPC_PROTOCOL_VERSION))
    );
}

#[test]
fn the_frame_wait_cap_is_the_runtimes() {
    let contract: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../contracts/client-transport-limits.json"
    ))
    .expect("contract parses");
    assert_eq!(
        contract["browserPaneFrameWaitMaxMs"].as_u64(),
        Some(BROWSER_PANE_FRAME_WAIT_MAX_MS)
    );
}

#[tokio::test]
async fn a_refused_action_reaches_the_renderer_with_its_reason() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let port = listener.local_addr().expect("addr").port();
    let body = r#"{"error":{"code":404,"message":"Unknown action: x","reason":"unknown_action"}}"#;
    tokio::spawn(async move {
        for _ in 0..2 {
            let (mut socket, _) = listener.accept().await.expect("accept");
            let mut read = [0u8; 4096];
            let _ = socket.read(&mut read).await;
            let answer = format!(
                "HTTP/1.1 404 Not Found\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            socket.write_all(answer.as_bytes()).await.expect("answer");
        }
    });
    let manager = ConnectionManager::new();
    manager.adopt_test_connection("c1", port).await;
    let request = IpcRequest {
        id: "req-2".to_owned(),
        method: "x".to_owned(),
        params: None,
        session_id: None,
    };
    let refused = manager.execute("c1", request.clone()).await;
    assert_eq!(
        refused.as_ref().expect_err("refused").to_string(),
        "http error: Unknown action: x (status 404)"
    );
    let envelope =
        refusal_envelope("req-2", manager.execute("c1", request).await).expect("envelope");
    assert_eq!(
        serde_json::to_value(envelope).expect("serializes"),
        json!({
            "id": "req-2",
            "error": {"code": 404, "message": "Unknown action: x", "reason": "unknown_action"}
        })
    );
}

#[tokio::test]
async fn a_disconnect_returns_once_the_runtime_has_the_close() {
    use futures_util::{SinkExt, StreamExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let port = listener.local_addr().expect("address").port();
    let (closed_tx, mut closed) = tokio::sync::oneshot::channel::<()>();
    tokio::spawn(async move {
        let (tcp, _) = listener.accept().await.expect("accept");
        let mut socket = tokio_tungstenite::accept_async(tcp).await.expect("upgrade");
        let state = json!({"type":"state","data":{"runtimeInstanceId":"rt"}}).to_string();
        socket
            .send(tokio_tungstenite::tungstenite::Message::Text(state.into()))
            .await
            .expect("snapshot");
        while let Some(Ok(message)) = socket.next().await {
            if message.is_close() {
                break;
            }
        }
        let _ = closed_tx.send(());
        // Reading on sends the close reply and ends the stream.
        while let Some(Ok(_)) = socket.next().await {}
    });
    let manager = ConnectionManager::new();
    let info = manager
        .connect(port, "t".into(), "b".into(), "attached", None, |_| true)
        .await
        .expect("connected");
    assert_eq!(info.ownership, "attached");
    manager.disconnect_all().await;
    assert!(closed.try_recv().is_ok(), "the runtime saw the close first");
}

#[test]
fn only_a_refusal_that_ran_nothing_becomes_an_envelope() {
    use crate::runtime_actions::named_refusal;
    let refused = |code: i64, reason: Option<&str>| {
        Err(ConnectionError::Refused {
            text: "http error".to_owned(),
            error: IpcError {
                code,
                message: "no".to_owned(),
                reason: reason.map(str::to_owned),
            },
        })
    };
    for answer in [
        refused(404, None),
        refused(404, Some("unknown_action")),
        refused(409, Some("session_not_open")),
    ] {
        assert!(named_refusal("r", answer).is_ok());
    }
    // A deadline or a failure mid-action may have run: it stays a transport error.
    for answer in [refused(504, None), refused(500, None)] {
        assert!(named_refusal("r", answer).is_err());
    }
}
