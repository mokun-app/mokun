use std::time::Duration;

use serde_json::json;

use crate::companion_wake::{backoff, parse_requests, WakeMode, WakeRequest};

#[test]
fn chat_and_code_requests_are_read() {
    let reply = json!({ "requests": [
        { "projectId": "p1", "workspace": "/data/chat", "mode": "chat" },
        { "projectId": "p2", "workspace": "/repo", "mode": "code" },
    ]});
    assert_eq!(
        parse_requests(&reply),
        vec![
            WakeRequest {
                workspace: "/data/chat".into(),
                mode: WakeMode::Chat
            },
            WakeRequest {
                workspace: "/repo".into(),
                mode: WakeMode::Code
            },
        ]
    );
}

#[test]
fn an_unknown_mode_or_missing_workspace_is_ignored() {
    let reply = json!({ "requests": [
        { "workspace": "/repo", "mode": "design" },
        { "mode": "code" },
        { "workspace": "", "mode": "chat" },
        { "workspace": "/repo" },
        "junk",
    ]});
    assert!(parse_requests(&reply).is_empty());
}

#[test]
fn an_empty_or_malformed_reply_has_no_requests() {
    assert!(parse_requests(&json!({ "requests": [] })).is_empty());
    assert!(parse_requests(&json!({})).is_empty());
}

#[test]
fn backoff_doubles_and_stops_at_the_cap() {
    assert_eq!(backoff(1), Duration::from_secs(2));
    assert_eq!(backoff(3), Duration::from_secs(8));
    assert_eq!(backoff(5), Duration::from_secs(30));
    assert_eq!(backoff(u32::MAX), Duration::from_secs(30));
}
