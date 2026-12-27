//! A kept runtime this shell joined holds no socket of it, so it may end when
//! nothing else needs it (`runtime-lifetime.ts`). The watcher must see that and
//! have the renderer sync again, which starts an owned one in its place.

use std::time::Instant;

use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::task::JoinHandle;

use super::super::{drop_stale, Background, Inner, Restart};
use crate::keep_alive_handover::ForegroundClaims;
use crate::ready_line::{Incumbent, Refusal, RefusalCode};
use crate::sidecar::attach::start_or_join;
use crate::sidecar::{RuntimeProcess, SidecarError};

/// A runtime that answers `/health` and `/api/activity` until aborted, and its lease.
async fn joined_runtime(busy: bool) -> (RuntimeProcess, JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let port = listener.local_addr().expect("address").port();
    let server = tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut request = [0u8; 2048];
            let _ = socket.read(&mut request).await;
            let body = json!({
                "ok": true, "instanceId": "rt-1", "protocolVersion": 1, "sandboxFloor": "require",
                "busy": busy
            })
            .to_string();
            let answer = format!(
                "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = socket.write_all(answer.as_bytes()).await;
        }
    });
    let run_dir = std::env::temp_dir().join(format!("mokun-kept-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&run_dir).expect("run dir");
    let lease = json!({ "pid": 4711, "port": port, "authToken": "t", "instanceId": "rt-1" });
    std::fs::write(run_dir.join("h-code.json"), lease.to_string()).expect("lease");
    let refusal = Refusal {
        code: RefusalCode::AlreadyRunning,
        incumbent: Some(Incumbent {
            pid: 4711,
            port,
            instance_id: Some("rt-1".into()),
        }),
    };
    let process = start_or_join(
        || {
            let refusal = refusal.clone();
            async move { Err(SidecarError::Refused(refusal)) }
        },
        &run_dir,
        "code",
    )
    .await
    .expect("joined");
    let _ = std::fs::remove_dir_all(&run_dir);
    (process, server)
}

fn keeping(process: RuntimeProcess) -> Inner {
    let mut inner = Inner::default();
    inner.running.insert(
        "a".to_owned(),
        Background {
            process,
            started: Instant::now(),
            path: "/work/a".to_owned(),
            surface: "code",
        },
    );
    inner
}

#[tokio::test]
async fn an_unwanted_runtime_stays_while_it_works_and_goes_once_idle() {
    for busy in [true, false] {
        let (process, server) = joined_runtime(busy).await;
        let mut inner = keeping(process);
        drop_stale(
            &mut inner,
            &ForegroundClaims::default(),
            &[],
            Instant::now(),
        )
        .await;
        assert_eq!(inner.running.contains_key("a"), busy, "busy: {busy}");
        server.abort();
    }
}

#[tokio::test]
async fn a_joined_runtime_that_ends_is_started_again_and_counts_as_no_crash() {
    let (process, server) = joined_runtime(false).await;
    assert!(process.is_attached());
    let mut inner = keeping(process);
    inner.wanted = vec!["a".to_owned()];
    assert!(!inner.resync_due(Instant::now()));

    server.abort();
    let _ = server.await;
    assert!(inner.resync_due(Instant::now()));

    let now = Instant::now();
    let keep = vec!["a".to_owned()];
    drop_stale(&mut inner, &ForegroundClaims::default(), &keep, now).await;
    assert!(inner.running.is_empty());
    // Nothing to wait for: the same sync starts an owned one.
    assert_eq!(inner.crashes.verdict("a", now), Restart::Now);
}
