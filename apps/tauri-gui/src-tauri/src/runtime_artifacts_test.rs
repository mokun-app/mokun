use std::time::Duration;

use super::*;
use crate::artifact_preview::ExportOptions;

#[tokio::test]
async fn artifact_requests_reject_a_malformed_session_id_before_connecting() {
    let manager = ConnectionManager::new();
    let error = manager
        .artifact_response("c1", "../other/x", "artifacts/a.html", &[], 5)
        .await
        .expect_err("rejected");
    assert!(matches!(error, ConnectionError::InvalidSessionId));
    let error = manager
        .fetch_browser_pane_frame("c1", "a/b", 0, 0)
        .await
        .expect_err("rejected");
    assert!(matches!(error, ConnectionError::InvalidSessionId));
}

#[test]
fn artifact_url_joins_session_and_chat_ref_with_one_slash() {
    let url = artifact_url(4100, "sid-1", "artifacts/unit/index.html", &[]).unwrap();
    assert_eq!(
        url.as_str(),
        "http://127.0.0.1:4100/api/artifacts/sid-1/artifacts/unit/index.html"
    );
    assert!(!url.path().contains("//"));
}

#[test]
fn artifact_url_percent_encodes_each_ref_segment() {
    let url = artifact_url(4100, "sid-1", "artifacts/my site/ü#1?.html", &[]).unwrap();
    assert_eq!(
        url.path(),
        "/api/artifacts/sid-1/artifacts/my%20site/%C3%BC%231%3F.html"
    );
    assert!(url.fragment().is_none() && url.query().is_none());
    assert!(!url.path().contains("//"));
}

#[test]
fn artifact_url_keeps_windows_working_folder_ref_segments() {
    let url = artifact_url(4100, "sid-1", "@fs/C:/Users/me/site/index.html", &[]).unwrap();
    assert_eq!(
        url.path(),
        "/api/artifacts/sid-1/@fs/C:/Users/me/site/index.html"
    );
    assert!(!url.path().contains("//"));
}

#[test]
fn artifact_url_appends_query_pairs() {
    let query = [("view", "design".to_owned()), ("version", "a b".to_owned())];
    let url = artifact_url(4100, "sid-1", "artifacts/x.html", &query).unwrap();
    assert_eq!(
        url.as_str(),
        "http://127.0.0.1:4100/api/artifacts/sid-1/artifacts/x.html?view=design&version=a+b"
    );
}

#[test]
fn a_recording_is_waited_for_twice_the_runtimes_render_deadline() {
    let contract: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../contracts/client-transport-limits.json"
    ))
    .expect("contract parses");
    assert_eq!(
        contract["renderJobDeadlineMs"].as_u64().map(u128::from),
        Some(RENDER_JOB_DEADLINE.as_millis())
    );
    assert_eq!(answer_wait(Some("mp4")), RECORDING_WAIT);
    assert_eq!(RECORDING_WAIT, Duration::from_secs(3600));
    assert_eq!(answer_wait(Some("pdf")), Duration::from_secs(180));
    assert_eq!(answer_wait(None), Duration::from_secs(60));
}

/// The export GET carries the UI language and hands back both remarks as sent.
#[tokio::test]
async fn an_artifact_answer_carries_the_locale_and_the_note_headers() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let port = listener.local_addr().expect("addr").port();
    let server = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.expect("accept");
        let mut read = [0u8; 4096];
        let size = socket.read(&mut read).await.expect("read");
        socket
            .write_all(
                b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\
                  X-Mokun-Export-Note: image-only-slides=2\r\n\
                  X-Mokun-Export-Note-Text: Folie%202\r\n\r\nok",
            )
            .await
            .expect("answer");
        String::from_utf8_lossy(&read[..size]).to_lowercase()
    });
    let manager = ConnectionManager::new();
    manager.adopt_test_connection("c1", port).await;
    manager.set_test_locale("c1", "de").await;
    let answer = manager
        .fetch_artifact_answer(
            "c1",
            "sid",
            "artifacts/d.html",
            Some("pptx"),
            &ExportOptions::default(),
        )
        .await
        .expect("answer");
    assert_eq!(answer.export_note.as_deref(), Some("image-only-slides=2"));
    assert_eq!(answer.export_note_text.as_deref(), Some("Folie%202"));
    assert!(server
        .await
        .expect("served")
        .contains("x-mokun-ui-locale: de"));
}
