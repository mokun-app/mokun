use super::ready_line::{ReadyLine, RuntimeStartupPayload};
use super::sidecar::*;
use std::fs;
use std::path::PathBuf;

fn temp_dir(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("mokun-sidecar-{label}-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

#[test]
fn resolve_finds_the_staged_bundle() {
    let root = temp_dir("resolve");
    let runtime = root.join("runtime");
    fs::create_dir_all(runtime.join("host-dist")).unwrap();
    fs::write(runtime.join("host-dist/bin.js"), "// entry").unwrap();
    let node_name = format!("node{}", std::env::consts::EXE_SUFFIX);
    fs::write(runtime.join(&node_name), "// node").unwrap();
    fs::create_dir_all(runtime.join("node_modules")).unwrap();

    let paths = SidecarPaths::resolve(&root, &SidecarEnv::default()).expect("resolved");
    assert_eq!(paths.cli_entry, runtime.join("host-dist/bin.js"));
    assert_eq!(paths.node_executable, runtime.join(&node_name));
    assert_eq!(paths.node_modules, Some(runtime.join("node_modules")));
    fs::remove_dir_all(root).ok();
}

#[test]
fn resolve_fails_closed_when_the_bundle_is_missing() {
    let root = temp_dir("missing");
    let error = SidecarPaths::resolve(&root, &SidecarEnv::default()).unwrap_err();
    assert!(matches!(error, SidecarError::BundleMissing(_)));
    fs::remove_dir_all(root).ok();
}

#[test]
fn resolve_honors_env_overrides_and_falls_back_to_path_node() {
    let root = temp_dir("override");
    let entry = root.join("custom/bin.js");
    fs::create_dir_all(entry.parent().unwrap()).unwrap();
    fs::write(&entry, "// entry").unwrap();

    let env = SidecarEnv {
        cli_entry: Some(entry.display().to_string()),
        ..SidecarEnv::default()
    };
    let paths = SidecarPaths::resolve(&root, &env).expect("resolved");
    // No bundled node staged: resolution defers to PATH at spawn time.
    assert_eq!(
        paths.node_executable,
        PathBuf::from(format!("node{}", std::env::consts::EXE_SUFFIX))
    );
    assert_eq!(paths.resources_root(), root);
    fs::remove_dir_all(root).ok();
}

#[tokio::test]
async fn read_ready_line_parses_a_real_subprocess_line() {
    let mut command = tokio::process::Command::new("node");
    command.arg("-e").arg(
        "process.stdout.write(JSON.stringify({port:4321,pid:process.pid,token:'tok',buildHash:'bh'})+'\\n')",
    );
    command.stdout(std::process::Stdio::piped());
    let mut child = command.spawn().expect("spawn node");
    let stdout = child.stdout.take().unwrap();
    let mut lines = tokio::io::BufReader::new(stdout).lines();

    let payload = ready(read_ready_line(&mut lines).await.expect("ready line"));
    assert_eq!(payload.port, 4321);
    assert_eq!(payload.token, "tok");
    assert_eq!(payload.build_hash, "bh");
    let _ = child.wait().await;
}

#[tokio::test]
async fn read_ready_line_fails_closed_on_early_exit() {
    let mut command = tokio::process::Command::new("node");
    command.arg("-e").arg("process.exit(0)");
    command.stdout(std::process::Stdio::piped());
    let mut child = command.spawn().expect("spawn node");
    let stdout = child.stdout.take().unwrap();
    let mut lines = tokio::io::BufReader::new(stdout).lines();

    let error = read_ready_line(&mut lines).await.unwrap_err();
    assert!(matches!(error, SidecarError::EarlyExit));
    let _ = child.wait().await;
}

fn ready(line: ReadyLine) -> RuntimeStartupPayload {
    match line {
        ReadyLine::Ready(payload) => payload,
        ReadyLine::Refused(refusal) => panic!("refused: {refusal:?}"),
    }
}

fn node_with_piped_stdio(script: &str) -> tokio::process::Child {
    let mut command = tokio::process::Command::new("node");
    command
        .arg("-e")
        .arg(script)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    command.spawn().expect("spawn node")
}

#[tokio::test]
async fn await_ready_reads_the_ready_line_behind_a_flood_of_stderr() {
    // The ready line follows only once the whole boot log has left the
    // child: far more than any OS pipe buffers, so it arrives only when the
    // handshake reads stderr while it waits.
    let mut child = node_with_piped_stdio(
        r#"process.stderr.write("[gui-server] boot line\n".repeat(50000), () =>
            process.stdout.write(JSON.stringify({port:4321,pid:process.pid,token:"tok",buildHash:"bh"}) + "\n"))"#,
    );

    let payload = ready(await_ready(&mut child).await.expect("ready line"));
    assert_eq!(payload.port, 4321);
    let _ = child.kill().await;
}

#[tokio::test]
async fn await_ready_reports_the_runtime_stderr_when_it_exits_early() {
    let mut child = node_with_piped_stdio(
        r#"console.error("[gui-server] boot started"); console.error("Error: memory store is unavailable"); process.exit(1)"#,
    );

    let error = await_ready(&mut child).await.unwrap_err();
    let SidecarError::StartupFailed { cause, stderr } = &error else {
        panic!("expected the runtime stderr in the error, got {error}");
    };
    assert!(matches!(**cause, SidecarError::EarlyExit));
    assert!(stderr.ends_with("Error: memory store is unavailable"));
    assert!(error.to_string().contains("memory store is unavailable"));
    let _ = child.wait().await;
}

#[tokio::test]
async fn await_ready_keeps_the_bare_cause_when_stderr_stayed_empty() {
    let mut child = node_with_piped_stdio("process.exit(0)");

    let error = await_ready(&mut child).await.unwrap_err();
    assert!(matches!(error, SidecarError::EarlyExit));
    let _ = child.wait().await;
}

// `Lines` is needed by the tests above.
use tokio::io::AsyncBufReadExt as _;
