use std::process::Stdio;

use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::*;

/// What the fake runtime does with `releaseRuntime`.
#[derive(Clone, Copy)]
enum Answer {
    Kept(bool),
    Never,
}

/// A runtime's action route; returns its port and the number of requests it saw.
async fn runtime(answer: Answer) -> (u16, std::sync::Arc<std::sync::atomic::AtomicU32>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let port = listener.local_addr().expect("address").port();
    let seen = std::sync::Arc::new(std::sync::atomic::AtomicU32::new(0));
    let counter = seen.clone();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut request = [0u8; 4096];
            let read = socket.read(&mut request).await.unwrap_or(0);
            if read == 0 {
                continue;
            }
            counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            let Answer::Kept(kept) = answer else {
                tokio::spawn(async move {
                    tokio::time::sleep(RELEASE_TIMEOUT * 4).await;
                    drop(socket);
                });
                continue;
            };
            let body = format!(r#"{{"id":"x","result":{{"kept":{kept}}}}}"#);
            let response = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = socket.write_all(response.as_bytes()).await;
        }
    });
    (port, seen)
}

fn payload(port: u16, pid: u32) -> RuntimeStartupPayload {
    RuntimeStartupPayload {
        port,
        pid,
        token: "t".into(),
        build_hash: "b".into(),
    }
}

/// A child that would run for a minute, spawned the way the sidecar spawns.
fn sleeper() -> (tokio::process::Child, u32) {
    let mut command = std::process::Command::new("node");
    command
        .args(["-e", "setTimeout(() => {}, 60000)"])
        .stdin(Stdio::null());
    crate::process::prepare(&mut command);
    let child = tokio::process::Command::from(command)
        .spawn()
        .expect("spawn node");
    let pid = child.id().expect("pid");
    (child, pid)
}

fn spawned(child: tokio::process::Child, port: u16, releasable: bool) -> RuntimeProcess {
    let pid = child.id().expect("pid");
    let guard = ProcessGuard::attach(&child).expect("guard");
    RuntimeProcess::spawned(
        OwnedChild::new(child),
        guard,
        payload(port, pid),
        releasable,
    )
}

fn alive(pid: u32) -> bool {
    // SAFETY: signal 0 only asks whether the process exists.
    unsafe { libc::kill(pid as i32, 0) == 0 }
}

fn end(pid: u32) {
    // SAFETY: ends the test's own child.
    unsafe {
        libc::kill(pid as i32, libc::SIGKILL);
    }
}

#[tokio::test]
async fn a_kept_runtime_survives_stop_and_the_dropped_handle() {
    let (port, seen) = runtime(Answer::Kept(true)).await;
    let (child, pid) = sleeper();
    let mut process = spawned(child, port, true);
    process.stop().await;
    assert!(process.is_attached());
    process.stop().await;
    drop(process);
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(alive(pid), "a kept runtime must not be signalled");
    assert_eq!(seen.load(std::sync::atomic::Ordering::SeqCst), 1);
    end(pid);
}

#[tokio::test]
async fn a_runtime_nobody_else_uses_is_terminated() {
    for answer in [Answer::Kept(false), Answer::Never] {
        let (port, seen) = runtime(answer).await;
        let (child, pid) = sleeper();
        let mut process = spawned(child, port, true);
        process.stop().await;
        assert!(!alive(pid));
        assert_eq!(seen.load(std::sync::atomic::Ordering::SeqCst), 1);
    }
}

#[tokio::test]
async fn the_companion_is_terminated_without_being_offered_to_others() {
    let (port, seen) = runtime(Answer::Kept(true)).await;
    let (child, pid) = sleeper();
    let mut process = spawned(child, port, false);
    process.stop().await;
    assert!(!alive(pid));
    assert_eq!(seen.load(std::sync::atomic::Ordering::SeqCst), 0);
}

#[tokio::test]
async fn dropping_a_spawned_handle_still_kills_the_child() {
    let (child, pid) = sleeper();
    drop(spawned(child, 1, true));
    // tokio reaps the killed child in the background.
    for _ in 0..50 {
        if !alive(pid) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("the child outlived its handle");
}

#[tokio::test]
async fn only_a_live_spawned_runtime_with_work_refuses_to_be_stopped() {
    // The fake answers every route the same: no `busy: false` reads as working.
    let (port, _) = runtime(Answer::Kept(false)).await;
    let (child, pid) = sleeper();
    let mut process = spawned(child, port, true);
    assert!(process.stop_would_lose_work().await);
    assert!(
        !RuntimeProcess::attached(payload(port, pid))
            .stop_would_lose_work()
            .await
    );
    end(pid);
    for _ in 0..100 {
        if process.try_exit_code().is_some() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(!process.stop_would_lose_work().await);
}

#[tokio::test]
async fn an_attached_runtime_is_neither_asked_nor_signalled() {
    let (port, seen) = runtime(Answer::Kept(false)).await;
    let (mut child, pid) = sleeper();
    let mut process = RuntimeProcess::attached(payload(port, pid));
    assert_eq!(process.try_exit_code(), None);
    process.stop().await;
    drop(process);
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(alive(pid));
    assert_eq!(seen.load(std::sync::atomic::Ordering::SeqCst), 0);
    let _ = child.kill().await;
}

#[test]
fn an_attached_runtime_has_exited_once_its_port_is_closed() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let port = listener.local_addr().expect("address").port();
    let mut process = RuntimeProcess::attached(payload(port, 1));
    assert_eq!(process.try_exit_code(), None);
    drop(listener);
    // A child another test is forking holds the listener until its exec.
    for _ in 0..100 {
        if process.try_exit_code() == Some(None) {
            return;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    panic!("a closed port still counts as running");
}
