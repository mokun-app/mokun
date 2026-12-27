use std::collections::HashSet;
use std::time::{Duration, Instant};

use serde_json::json;

use crate::runtime_pool::{
    capacity, holds_work, is_busy, parked_serves, runtime_state, should_park, should_take_parked,
    victims, CEILING_SLOTS, ESTIMATED_FOOTPRINT, FLOOR_SLOTS,
};

const GIB: u64 = 1024 * 1024 * 1024;

#[test]
fn capacity_follows_memory_and_the_heaviest_runtime() {
    // 32 GiB / 8 = 4 GiB of runtimes at 512 MiB each.
    assert_eq!(capacity(Some(32 * GIB), &[]), 8);
    // 16 GiB / 8 = 2 GiB of runtimes at 1 GiB (the heaviest measured).
    assert_eq!(capacity(Some(16 * GIB), &[400 * 1024 * 1024, GIB]), 2);
    assert_eq!(capacity(Some(24 * GIB), &[ESTIMATED_FOOTPRINT]), 6);
}

#[test]
fn capacity_stays_between_floor_and_ceiling() {
    assert_eq!(capacity(Some(2 * GIB), &[]), FLOOR_SLOTS);
    assert_eq!(capacity(Some(1024 * GIB), &[]), CEILING_SLOTS);
    assert_eq!(capacity(None, &[]), FLOOR_SLOTS);
    assert_eq!(capacity(Some(16 * GIB), &[0]), CEILING_SLOTS);
}

fn entries(now: Instant, ages: &[(&str, u64)]) -> Vec<(String, Instant)> {
    ages.iter()
        .map(|(key, age)| ((*key).to_owned(), now - Duration::from_secs(*age)))
        .collect()
}

#[test]
fn victims_are_the_least_recently_used_beyond_the_slots() {
    let now = Instant::now();
    let parked = entries(now, &[("/a", 30), ("/b", 90), ("/c", 10)]);
    assert_eq!(victims(&parked, 1, &HashSet::new()), vec!["/b", "/a"]);
    assert_eq!(victims(&parked, 3, &HashSet::new()), Vec::<String>::new());
}

#[test]
fn a_busy_runtime_is_never_a_victim_and_the_next_idle_one_goes_instead() {
    let now = Instant::now();
    let parked = entries(now, &[("/a", 30), ("/b", 90), ("/c", 10)]);
    let busy: HashSet<String> = ["/b".to_owned()].into_iter().collect();
    assert_eq!(victims(&parked, 2, &busy), vec!["/a"]);
    let all: HashSet<String> = ["/a", "/b", "/c"].iter().map(|k| (*k).to_owned()).collect();
    assert!(victims(&parked, 0, &all).is_empty());
}

#[test]
fn busy_means_generating_or_waiting_on_the_person() {
    let idle = json!({ "sessionActivity": { "s1": { "status": "idle", "generating": false } } });
    assert_eq!(is_busy(&idle), Some(false));
    for key in ["generating", "pendingPermission", "pendingUserInput"] {
        let state = json!({ "sessionActivity": { "s1": { key: true } } });
        assert_eq!(is_busy(&state), Some(true), "{key}");
    }
    assert_eq!(is_busy(&json!({ "sessionActivity": {} })), Some(false));
    assert_eq!(is_busy(&json!({ "other": 1 })), None);
}

#[test]
fn a_runtime_that_does_not_answer_counts_as_busy_and_reports_no_rows() {
    let state = runtime_state("/work/app", true, None);
    assert!(state.busy);
    assert!(state.pooled);
    assert!(state.session_activity.is_null());
}

#[test]
fn the_probe_passes_the_runtime_rows_through() {
    let snapshot = json!({
        "sessionActivity": { "s1": { "status": "running", "generating": true } },
        "unseenCompletions": ["s2"],
        "messages": ["not forwarded"]
    });
    let state = runtime_state("/work/app", false, Some(&snapshot));
    assert!(state.busy);
    assert!(!state.pooled);
    assert_eq!(state.session_activity["s1"]["status"], "running");
    assert_eq!(state.unseen_completions, json!(["s2"]));
    let wire = serde_json::to_value(&state).expect("serializes");
    assert!(wire.get("messages").is_none());
    assert_eq!(wire["sessionActivity"]["s1"]["generating"], true);
    assert_eq!(wire["workspace"], "/work/app");
}

#[test]
fn a_healthy_runtime_of_either_surface_is_parked_not_stopped() {
    assert!(should_park("code", true, false));
    assert!(should_park("chat", true, false));
    assert!(!should_park("chat", false, false));
    assert!(!should_park("chat", true, true));
    assert!(!should_park("other", true, false));
}

#[test]
fn a_parked_runtime_is_taken_for_either_surface() {
    assert!(should_take_parked("code", false));
    assert!(should_take_parked("chat", false));
    assert!(!should_take_parked("chat", true));
}

#[test]
fn a_parked_runtime_serves_only_its_own_surface_and_folder() {
    let chat = ("/data/chat", "chat");
    assert!(parked_serves(chat, "/data/chat/", "chat"));
    assert!(!parked_serves(chat, "/data/chat", "code"));
    assert!(!parked_serves(chat, "/work/a", "chat"));
}

/// A runtime answering each request by its path, until the test ends.
async fn activity_runtime(routes: &'static [(&'static str, u16, &'static str)]) -> u16 {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let port = listener.local_addr().expect("address").port();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut buffer = [0u8; 2048];
            let read = socket.read(&mut buffer).await.unwrap_or(0);
            let request = String::from_utf8_lossy(&buffer[..read]).into_owned();
            let (status, body) = routes
                .iter()
                .find(|(path, ..)| request.starts_with(&format!("GET {path} ")))
                .map_or((404, "{}"), |(_, status, body)| (*status, *body));
            let answer = format!(
                "HTTP/1.1 {status} X\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = socket.write_all(answer.as_bytes()).await;
        }
    });
    port
}

const IDLE_CHATS: &str = r#"{"sessionActivity":{"s1":{"generating":false}}}"#;

#[tokio::test]
async fn eviction_asks_the_runtime_whether_it_holds_work() {
    let client = reqwest::Client::builder()
        .no_proxy()
        .build()
        .expect("client");
    // Work without a generating chat (a script run, an index pass) keeps the runtime.
    for (routes, busy) in [
        (
            &[
                ("/api/activity", 200, r#"{"busy":true,"work":"working"}"#),
                ("/api/state", 200, IDLE_CHATS),
            ][..],
            true,
        ),
        (&[("/api/activity", 200, r#"{"busy":false}"#)][..], false),
        // No route: the chats' rows decide.
        (&[("/api/state", 200, IDLE_CHATS)][..], false),
        (&[][..], true),
        // Shutting down or unreadable: not stopped by the pool.
        (&[("/api/activity", 503, "{}")][..], true),
        (&[("/api/activity", 200, "{}")][..], true),
    ] {
        let port = activity_runtime(routes).await;
        assert_eq!(holds_work(&client, port, "t").await, busy, "{routes:?}");
    }
}
