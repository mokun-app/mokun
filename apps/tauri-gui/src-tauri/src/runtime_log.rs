//! The one writer of `<config dir>/logs/runtime.log` for the Tauri shell.
//!
//! Mirrors `RuntimeLogSink` (`packages/swift-gui/Mokun/RuntimeLogSink.swift`):
//! every runtime's stderr and the shell's own sidecar lifecycle lines go
//! through one append handle, whole lines only, rotated at a size cap into
//! `runtime.log.1` … `.3`. The child learns the folder from `MOKUN_LOG_DIR`,
//! which is also where `mokun diagnostics export` looks.

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

pub const LOG_FILE_NAME: &str = "runtime.log";

/// Size at which the live file rotates (`RuntimeLogSink.maxFileBytes`).
/// @provenance contract
pub const MAX_FILE_BYTES: u64 = 10 * 1024 * 1024;
/// Rotated copies kept next to the live file (`RuntimeLogSink.rotatedGenerations`).
/// @provenance contract
pub const ROTATED_GENERATIONS: u32 = 3;

pub struct RuntimeLog {
    dir: PathBuf,
    max_bytes: u64,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    file: Option<File>,
    size: u64,
    reported: bool,
}

impl RuntimeLog {
    pub fn new(dir: PathBuf, max_bytes: u64) -> Self {
        Self {
            dir,
            max_bytes,
            state: Mutex::new(State::default()),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn path(&self) -> PathBuf {
        self.dir.join(LOG_FILE_NAME)
    }

    fn generation(&self, generation: u32) -> PathBuf {
        match generation {
            0 => self.path(),
            n => self.dir.join(format!("{LOG_FILE_NAME}.{n}")),
        }
    }

    /// Appends one whole line. A failure is reported once and then dropped:
    /// logging must never stall or fail the runtime whose pipe is being drained.
    pub fn append(&self, line: &str) {
        let Ok(mut state) = self.state.lock() else {
            return;
        };
        if let Err(error) = self.write_line(&mut state, line) {
            state.file = None;
            if !state.reported {
                state.reported = true;
                eprintln!(
                    "[runtime-log] cannot write {}: {error}",
                    self.path().display()
                );
            }
        }
    }

    fn write_line(&self, state: &mut State, line: &str) -> std::io::Result<()> {
        let mut bytes = line.trim_end_matches(['\r', '\n']).as_bytes().to_vec();
        bytes.push(b'\n');
        let length = bytes.len() as u64;
        if state.file.is_none() {
            self.open(state)?;
        }
        if state.size > 0 && state.size + length > self.max_bytes {
            self.rotate(state)?;
        }
        let Some(file) = state.file.as_mut() else {
            return Ok(());
        };
        file.write_all(&bytes)?;
        state.size += length;
        Ok(())
    }

    fn open(&self, state: &mut State) -> std::io::Result<()> {
        create_private_dir(&self.dir)?;
        let file = private_options()
            .append(true)
            .create(true)
            .open(self.path())?;
        state.size = file.metadata()?.len();
        state.file = Some(file);
        Ok(())
    }

    fn rotate(&self, state: &mut State) -> std::io::Result<()> {
        state.file = None;
        let _ = fs::remove_file(self.generation(ROTATED_GENERATIONS));
        for generation in (0..ROTATED_GENERATIONS).rev() {
            let _ = fs::rename(self.generation(generation), self.generation(generation + 1));
        }
        state.size = 0;
        self.open(state)
    }
}

/// Runtime lines carry paths and provider error text: owner-only.
#[cfg(unix)]
fn private_options() -> OpenOptions {
    use std::os::unix::fs::OpenOptionsExt;
    let mut options = OpenOptions::new();
    options.mode(0o600);
    options
}

/// The config directory of a Windows user is already theirs alone.
#[cfg(not(unix))]
fn private_options() -> OpenOptions {
    OpenOptions::new()
}

fn create_private_dir(dir: &Path) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(dir)
    }
    #[cfg(not(unix))]
    {
        fs::create_dir_all(dir)
    }
}

/// The process-wide sink, `None` when the config directory cannot be resolved.
pub fn shared() -> Option<&'static RuntimeLog> {
    static SHARED: OnceLock<Option<RuntimeLog>> = OnceLock::new();
    SHARED
        .get_or_init(|| {
            let config = crate::companion::current_config_dir().ok()?;
            Some(RuntimeLog::new(config.join("logs"), MAX_FILE_BYTES))
        })
        .as_ref()
}

/// One stderr line of a runtime, already stamped by the runtime itself.
pub fn runtime_line(line: &str) {
    if let Some(log) = shared() {
        log.append(line);
    }
}

/// A shell lifecycle event, stamped like the runtime's text lines
/// (`<ISO ts> pid=<pid> <role> <line>`) so the two read as one timeline.
pub fn sidecar_event(message: &str) {
    if let Some(log) = shared() {
        let flat = message.replace(['\r', '\n'], " ");
        log.append(&format!(
            "{} pid={} shell [sidecar] {flat}",
            iso_utc_now(),
            std::process::id()
        ));
    }
}

fn iso_utc_now() -> String {
    let since = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    iso_utc(since.as_millis() as u64)
}

/// `YYYY-MM-DDTHH:MM:SS.mmmZ` for epoch milliseconds (civil-from-days).
pub fn iso_utc(epoch_ms: u64) -> String {
    let days = (epoch_ms / 86_400_000) as i64;
    let ms_of_day = epoch_ms % 86_400_000;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * shifted_month + 2) / 5 + 1;
    let month = if shifted_month < 10 {
        shifted_month + 3
    } else {
        shifted_month - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        ms_of_day / 3_600_000,
        ms_of_day / 60_000 % 60,
        ms_of_day / 1_000 % 60,
        ms_of_day % 1_000
    )
}
