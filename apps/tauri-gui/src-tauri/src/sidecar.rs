//! Sole owner of runtime process start/stop.
//!
//! Launches only the bundled Node executable with the bundled CLI entry and a
//! controlled argv/environment (mirroring `RuntimeManager.swift`), parses a
//! bounded ready line, drains pipes afterwards, and hands out the runtime
//! handle (`runtime_process`). A folder that a runtime already serves refuses
//! the start; `runtime_attach` then joins that one through its lease.
//!
//! Two roles share this owner: the desktop window's runtime and the iOS
//! companion runtime (`gui run --companion`, driven by `companion.rs`). Their
//! argv/env come from one pure `launch_spec` so the sandbox floor and parent
//! watchdog can never diverge between them. The companion never attaches.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, BufReader, Lines};
use tokio::process::{Child, ChildStderr, ChildStdout, Command};
use tokio::sync::oneshot;

use crate::process::ProcessGuard;
use crate::ready_line::{
    start_wait, ReadyLine, ReadyLineBuffer, ReadyLineError, Refusal, StartWait,
};
use crate::runtime_stderr::{drain_lossy_lines, RecentStderr};

#[path = "runtime_attach.rs"]
pub mod attach;
#[path = "runtime_process.rs"]
mod handle;
use handle::OwnedChild;
pub use handle::RuntimeProcess;

/// Grace period between `SIGTERM`/job terminate and forced `SIGKILL`.
pub const STOP_GRACE: Duration = Duration::from_millis(400);

/// How long a failed start waits for stderr to close, so the lines a dying
/// child wrote last are in the error.
/// @provenance design
pub const STDERR_SETTLE: Duration = Duration::from_millis(400);

#[derive(Debug, thiserror::Error)]
pub enum SidecarError {
    #[error("runtime bundle not found: {0}")]
    BundleMissing(String),
    #[error("failed to spawn runtime: {0}")]
    Spawn(String),
    #[error("runtime exited before signalling readiness")]
    EarlyExit,
    #[error(transparent)]
    ReadyLine(#[from] ReadyLineError),
    #[error("a Mokun runtime already serves this folder")]
    Refused(Refusal),
    #[error(transparent)]
    Attach(#[from] attach::AttachError),
    #[error("{cause}\nruntime stderr:\n{stderr}")]
    StartupFailed {
        cause: Box<SidecarError>,
        stderr: String,
    },
}

/// Environment overrides for locating the staged runtime bundle.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SidecarEnv {
    pub node_executable: Option<String>,
    pub cli_entry: Option<String>,
    pub bundle_root: Option<String>,
    pub node_modules: Option<String>,
    pub resources: Option<String>,
}

impl SidecarEnv {
    pub fn from_process() -> Self {
        let read = |key: &str| std::env::var(key).ok().filter(|value| !value.is_empty());
        Self {
            node_executable: read("MOKUN_NODE"),
            cli_entry: read("MOKUN_CLI_ENTRY"),
            bundle_root: read("MOKUN_BUNDLE_ROOT"),
            node_modules: read("MOKUN_NODE_PATH"),
            resources: read("MOKUN_RESOURCES"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SidecarPaths {
    pub node_executable: PathBuf,
    pub cli_entry: PathBuf,
    pub bundle_root: PathBuf,
    pub node_modules: Option<PathBuf>,
    pub resources: Option<PathBuf>,
}

impl SidecarPaths {
    /// Folder the stager writes the runtime bundle into (host-dist, node, the
    /// licence texts): `MOKUN_BUNDLE_ROOT`, else `<resources>/runtime`.
    pub fn bundle_root_for(resource_dir: &Path, env: &SidecarEnv) -> PathBuf {
        env.bundle_root
            .as_ref()
            .map(PathBuf::from)
            .or_else(|| {
                let staged = resource_dir.join("runtime");
                staged.is_dir().then_some(staged)
            })
            .unwrap_or_else(|| resource_dir.to_path_buf())
    }

    pub fn resolve(resource_dir: &Path, env: &SidecarEnv) -> Result<Self, SidecarError> {
        let bundle_root = Self::bundle_root_for(resource_dir, env);

        let cli_entry = env
            .cli_entry
            .as_ref()
            .map(PathBuf::from)
            .unwrap_or_else(|| bundle_root.join("host-dist/bin.js"));
        if !cli_entry.is_file() {
            return Err(SidecarError::BundleMissing(cli_entry.display().to_string()));
        }

        // The stager writes the platform's Node name (`node.exe` on Windows),
        // so the lookup and the PATH fallback must use the same suffix.
        let node_binary = format!("node{}", std::env::consts::EXE_SUFFIX);
        let node_executable = env
            .node_executable
            .as_ref()
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                let bundled = bundle_root.join(&node_binary);
                if bundled.is_file() {
                    bundled
                } else {
                    // Explicitly unstaged (development): resolve from PATH.
                    PathBuf::from(&node_binary)
                }
            });

        let node_modules = env.node_modules.as_ref().map(PathBuf::from).or_else(|| {
            let staged = bundle_root.join("node_modules");
            staged.is_dir().then_some(staged)
        });

        Ok(Self {
            node_executable,
            cli_entry,
            bundle_root,
            node_modules,
            resources: env.resources.as_ref().map(PathBuf::from),
        })
    }

    /// Resources root passed to the runtime as `MOKUN_RESOURCES`. When the
    /// bundle is staged under `<resources>/runtime`, the resources root is its
    /// parent; otherwise the bundle root itself is the resources root.
    pub(crate) fn resources_root(&self) -> PathBuf {
        if let Some(resources) = &self.resources {
            return resources.clone();
        }
        let staged_under_runtime = self
            .bundle_root
            .file_name()
            .is_some_and(|name| name == "runtime");
        if staged_under_runtime {
            self.bundle_root
                .parent()
                .map_or_else(|| self.bundle_root.clone(), Path::to_path_buf)
        } else {
            self.bundle_root.clone()
        }
    }
}

/// Windows keeps a pipe open so closing it can ask the runtime to stop.
fn runtime_stdin() -> Stdio {
    if cfg!(windows) {
        Stdio::piped()
    } else {
        Stdio::null()
    }
}

/// Bind scope for the iOS companion listener (runtime `MOKUN_COMPANION_BIND`).
/// Loopback is the runtime default; all-interfaces is the runtime's explicit
/// pairing opt-in and is only ever chosen by the user.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CompanionBind {
    Loopback,
    AllInterfaces,
}

impl CompanionBind {
    pub fn host(self) -> &'static str {
        match self {
            Self::Loopback => "127.0.0.1",
            Self::AllInterfaces => "0.0.0.0",
        }
    }
}

/// Which runtime this shell launches. Both roles share the bundle, the
/// sandbox floor and the parent watchdog; only argv and the companion
/// environment differ.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RuntimeRole {
    /// The desktop window's own runtime (loopback, per-start token).
    Desktop { surface_mode: String },
    /// `gui run --companion` (mirrors `RuntimeManager.startCompanion`).
    Companion { bind: CompanionBind },
}

/// Inherited variables the companion must never pick up from the user's
/// environment: bind scope and token are decided by this owner (an inherited
/// `MOKUN_COMPANION_BIND=0.0.0.0` would silently widen a loopback listener,
/// an inherited token would defeat rotation), and the legacy `?token=` WS
/// fallback stays off (clients authenticate with the header).
pub const COMPANION_SCRUBBED_ENV: &[&str] = &[
    "MOKUN_COMPANION_TOKEN",
    "MOKUN_WS_QUERY_TOKEN",
    "MOKUN_GUI_MODE",
];

/// Fully resolved process launch (pure; unit-tested for argv/env shape).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LaunchSpec {
    pub program: PathBuf,
    pub args: Vec<OsString>,
    pub current_dir: PathBuf,
    pub env: Vec<(&'static str, OsString)>,
    pub env_remove: Vec<&'static str>,
}

impl LaunchSpec {
    pub fn env_value(&self, key: &str) -> Option<&OsString> {
        self.env
            .iter()
            .find(|(name, _)| *name == key)
            .map(|(_, value)| value)
    }
}

/// Best-effort. A missing home directory or an unwritable folder leaves the
/// variable unset, and the runtime starts without a bytecode cache.
fn prepare_node_compile_cache() -> Option<PathBuf> {
    let config = crate::companion::current_config_dir().ok()?;
    let cache = crate::companion::node_compile_cache_dir(&config);
    std::fs::create_dir_all(&cache).ok()?;
    Some(cache)
}

pub fn launch_spec(
    paths: &SidecarPaths,
    workspace_root: &Path,
    port: u16,
    role: &RuntimeRole,
    parent_pid: u32,
    compile_cache: Option<&Path>,
    log_dir: Option<&Path>,
) -> LaunchSpec {
    let mut args: Vec<OsString> = vec![
        paths.cli_entry.clone().into_os_string(),
        "gui".into(),
        "run".into(),
    ];
    if matches!(role, RuntimeRole::Companion { .. }) {
        args.push("--companion".into());
    }
    args.extend([
        OsString::from("--workspace"),
        workspace_root.as_os_str().to_owned(),
        OsString::from("--port"),
        OsString::from(port.to_string()),
    ]);

    let mut env: Vec<(&'static str, OsString)> = vec![
        (
            "MOKUN_BUNDLE_ROOT",
            paths.bundle_root.clone().into_os_string(),
        ),
        ("MOKUN_RESOURCES", paths.resources_root().into_os_string()),
        ("MOKUN_PARENT_PID", parent_pid.to_string().into()),
        // TSEC-3: Tauri-owned local execution is non-downgradable — the
        // runtime's sandbox floor pins `require` for this process; persisted
        // settings cannot fall below it. Where the required containment cannot
        // initialize (no adapter on Linux/Windows yet), shell spawns fail
        // closed instead of launching unsandboxed.
        ("MOKUN_OS_SHELL_SANDBOX_FLOOR", attach::SANDBOX_FLOOR.into()),
    ];
    if let Some(cache) = compile_cache {
        env.push(("NODE_COMPILE_CACHE", cache.as_os_str().to_os_string()));
    }
    if let Some(log_dir) = log_dir {
        env.push(("MOKUN_LOG_DIR", log_dir.as_os_str().to_os_string()));
    }
    // The runtime treats stdin EOF as a stop request only when told to; a null
    // stdin elsewhere would read as EOF at once.
    if cfg!(windows) {
        env.push(("MOKUN_STOP_ON_STDIN_EOF", "1".into()));
    }
    let mut env_remove = Vec::new();
    match role {
        RuntimeRole::Desktop { surface_mode } => {
            // The CLI reads MOKUN_GUI_MODE to choose the code vs chat surface.
            env.push(("MOKUN_GUI_MODE", surface_mode.clone().into()));
            // Its provider keys follow from the credential store (`key_seed`).
            env.push((crate::key_seed::KEYS_FROM_HOST_ENV, "1".into()));
        }
        RuntimeRole::Companion { bind } => {
            env.push(("MOKUN_COMPANION", "1".into()));
            // Same as the Swift companion spawn: its shell tasks write through
            // files, never a TTY this shell does not own.
            env.push(("MOKUN_FORCE_FILE_BACKED_SHELL", "1".into()));
            env.push(("MOKUN_COMPANION_BIND", bind.host().into()));
            env_remove.extend_from_slice(COMPANION_SCRUBBED_ENV);
        }
    }
    if let Some(node_modules) = &paths.node_modules {
        env.push(("NODE_PATH", node_modules.clone().into_os_string()));
    }

    LaunchSpec {
        program: paths.node_executable.clone(),
        args,
        current_dir: paths.bundle_root.clone(),
        env,
        env_remove,
    }
}

/// Spawn the bundled runtime for `workspace_root` and wait for readiness.
pub async fn spawn_runtime(
    paths: &SidecarPaths,
    workspace_root: &Path,
    surface_mode: &str,
    port: u16,
) -> Result<RuntimeProcess, SidecarError> {
    let role = RuntimeRole::Desktop {
        surface_mode: surface_mode.to_owned(),
    };
    spawn_role(paths, workspace_root, port, &role).await
}

/// Spawn the iOS companion runtime (`gui run --companion`) and wait for its
/// ready line, which carries the stable companion token.
pub async fn spawn_companion(
    paths: &SidecarPaths,
    workspace_root: &Path,
    port: u16,
    bind: CompanionBind,
) -> Result<RuntimeProcess, SidecarError> {
    spawn_role(
        paths,
        workspace_root,
        port,
        &RuntimeRole::Companion { bind },
    )
    .await
}

fn role_name(role: &RuntimeRole) -> &'static str {
    match role {
        RuntimeRole::Desktop { .. } => "desktop",
        RuntimeRole::Companion { .. } => "companion",
    }
}

/// The command of one launch, with its pipes and platform flags.
fn command_for(spec: &LaunchSpec) -> Command {
    let mut std_command = std::process::Command::new(&spec.program);
    std_command
        .args(&spec.args)
        .current_dir(&spec.current_dir)
        .stdin(runtime_stdin())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for key in &spec.env_remove {
        std_command.env_remove(key);
    }
    for (key, value) in &spec.env {
        std_command.env(key, value);
    }

    #[cfg(unix)]
    crate::process::prepare(&mut std_command);
    // A GUI parent has no console; without this flag Windows opens a console
    // window for the node child.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std_command.creation_flags(CREATE_NO_WINDOW);
    }
    Command::from(std_command)
}

async fn spawn_role(
    paths: &SidecarPaths,
    workspace_root: &Path,
    port: u16,
    role: &RuntimeRole,
) -> Result<RuntimeProcess, SidecarError> {
    // The runtime's first opens are its slowest part on a cold start.
    crate::startup_warm::warm(&paths.bundle_root);
    let compile_cache = prepare_node_compile_cache();
    let log_dir = crate::runtime_log::shared().map(|log| log.dir());
    let spec = launch_spec(
        paths,
        workspace_root,
        port,
        role,
        std::process::id(),
        compile_cache.as_deref(),
        log_dir,
    );
    let started = std::time::Instant::now();
    let child = command_for(&spec).spawn().map_err(|error| {
        crate::runtime_log::sidecar_event(&format!("spawn failed: {error}"));
        SidecarError::Spawn(error.to_string())
    })?;
    crate::runtime_log::sidecar_event(&format!(
        "spawned runtime pid={} port={port} role={}",
        child.id().unwrap_or(0),
        role_name(role)
    ));

    let guard =
        ProcessGuard::attach(&child).map_err(|error| SidecarError::Spawn(error.to_string()))?;
    // Killed on every way out of the handshake below, so a failed start never
    // orphans a live runtime that keeps holding its loopback port.
    let mut child = OwnedChild::new(child);
    let ready = match child.get_mut() {
        Some(child) => await_ready(child).await,
        None => Err(SidecarError::EarlyExit),
    };
    let elapsed = started.elapsed().as_millis();
    let payload = match ready {
        Ok(ReadyLine::Ready(payload)) => payload,
        Ok(ReadyLine::Refused(refusal)) => {
            crate::runtime_log::sidecar_event("start refused: the folder has a runtime");
            return Err(SidecarError::Refused(refusal));
        }
        Err(error) => {
            crate::runtime_log::sidecar_event(&format!(
                "runtime not ready after {elapsed} ms: {error}"
            ));
            return Err(error);
        }
    };
    crate::runtime_log::sidecar_event(&format!("runtime ready after {elapsed} ms"));
    let releasable = matches!(role, RuntimeRole::Desktop { .. });
    Ok(RuntimeProcess::spawned(child, guard, payload, releasable))
}

/// Startup handshake over the child's pipes. Stderr is read from the first
/// byte: the runtime logs its boot there before the ready line, and an unread
/// pipe fills — Windows gives an anonymous pipe a few KiB and Node writes
/// stdio pipes blocking there — so the child would stall before it ever
/// signals readiness. A failed handshake carries the latest stderr lines.
pub async fn await_ready(child: &mut Child) -> Result<ReadyLine, SidecarError> {
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| SidecarError::Spawn("stdout not captured".into()))?;
    let stderr = child.stderr.take().map(drain_stderr);
    let mut lines = BufReader::new(stdout).lines();
    match read_ready_line(&mut lines).await {
        Ok(payload) => {
            drain_stdout(lines);
            Ok(payload)
        }
        Err(cause) => Err(with_recent_stderr(cause, stderr).await),
    }
}

/// Read lines until the bounded ready payload arrives, the child exits, or the
/// start passes `READY_LINE_CAP`. A child that is merely slow is not killed;
/// each `SLOW_START_MARK` it is still booting is written to the runtime log.
pub async fn read_ready_line(
    lines: &mut Lines<BufReader<ChildStdout>>,
) -> Result<ReadyLine, SidecarError> {
    let mut buffer = ReadyLineBuffer::new();
    let began = tokio::time::Instant::now();
    loop {
        let StartWait::Wait(wait) = start_wait(began.elapsed()) else {
            return Err(SidecarError::ReadyLine(ReadyLineError::Timeout));
        };
        match tokio::time::timeout(wait, lines.next_line()).await {
            Err(_) => crate::runtime_log::sidecar_event(&format!(
                "runtime still starting after {} s",
                began.elapsed().as_secs()
            )),
            Ok(Ok(Some(line))) => {
                if let Some(payload) =
                    buffer.push(&format!("{line}\n"), std::time::Instant::now())?
                {
                    return Ok(payload);
                }
            }
            Ok(Ok(None)) => return Err(SidecarError::EarlyExit),
            Ok(Err(error)) => return Err(SidecarError::Spawn(error.to_string())),
        }
    }
}

/// Keep draining stdout after readiness so the child never blocks on a full
/// pipe. The CLI contract sends diagnostics to stderr, so these lines are
/// rare; they are surfaced with a prefix and never treated as state.
fn drain_stdout(lines: Lines<BufReader<ChildStdout>>) {
    tokio::spawn(drain_lossy_lines(lines.into_inner(), |line| {
        if !line.trim().is_empty() {
            eprintln!("[runtime] {line}");
            crate::runtime_log::runtime_line(line);
        }
    }));
}

struct StderrDrain {
    recent: Arc<Mutex<RecentStderr>>,
    closed: oneshot::Receiver<()>,
}

fn drain_stderr(stderr: ChildStderr) -> StderrDrain {
    let recent = Arc::new(Mutex::new(RecentStderr::default()));
    let (closed_tx, closed) = oneshot::channel();
    let sink = Arc::clone(&recent);
    tokio::spawn(async move {
        drain_lossy_lines(BufReader::new(stderr), |line| {
            eprintln!("[runtime] {line}");
            crate::runtime_log::runtime_line(line);
            if let Ok(mut recent) = sink.lock() {
                recent.push(line);
            }
        })
        .await;
        let _ = closed_tx.send(());
    });
    StderrDrain { recent, closed }
}

async fn with_recent_stderr(cause: SidecarError, drain: Option<StderrDrain>) -> SidecarError {
    let Some(drain) = drain else {
        return cause;
    };
    // A child that just exited may still have lines in the pipe; a hung one
    // never closes it, so the wait is bounded.
    let _ = tokio::time::timeout(STDERR_SETTLE, drain.closed).await;
    let stderr = drain
        .recent
        .lock()
        .map(|recent| recent.text())
        .unwrap_or_default();
    if stderr.is_empty() {
        return cause;
    }
    SidecarError::StartupFailed {
        cause: Box::new(cause),
        stderr,
    }
}
