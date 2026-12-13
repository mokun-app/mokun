use std::path::PathBuf;
use std::sync::Arc;

use super::runtime_log::*;

fn temp_dir(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "mokun-runtime-log-{label}-{}",
        uuid::Uuid::new_v4()
    ))
}

fn read(dir: &std::path::Path, name: &str) -> String {
    std::fs::read_to_string(dir.join(name)).unwrap_or_default()
}

#[test]
fn creates_the_folder_and_appends_across_opens() {
    let dir = temp_dir("append").join("logs");
    RuntimeLog::new(dir.clone(), MAX_FILE_BYTES).append("first");
    RuntimeLog::new(dir.clone(), MAX_FILE_BYTES).append("second\r\n");
    assert_eq!(read(&dir, LOG_FILE_NAME), "first\nsecond\n");
    std::fs::remove_dir_all(dir.parent().unwrap()).ok();
}

#[test]
fn rotates_at_the_cap_and_keeps_three_generations() {
    let dir = temp_dir("rotate");
    let log = RuntimeLog::new(dir.clone(), 10);
    for index in 0..6 {
        log.append(&format!("line-{index}"));
    }
    // Each 7-byte line pushes the next past the 10-byte cap.
    assert_eq!(read(&dir, LOG_FILE_NAME), "line-5\n");
    assert_eq!(read(&dir, "runtime.log.1"), "line-4\n");
    assert_eq!(read(&dir, "runtime.log.2"), "line-3\n");
    assert_eq!(read(&dir, "runtime.log.3"), "line-2\n");
    assert!(!dir.join("runtime.log.4").exists());
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn concurrent_writers_never_split_a_line() {
    let dir = temp_dir("concurrent");
    let log = Arc::new(RuntimeLog::new(dir.clone(), MAX_FILE_BYTES));
    let handles: Vec<_> = (0..8)
        .map(|writer| {
            let log = Arc::clone(&log);
            std::thread::spawn(move || {
                let line = format!("writer-{writer} {}", "x".repeat(2_000));
                for _ in 0..50 {
                    log.append(&line);
                }
            })
        })
        .collect();
    for handle in handles {
        handle.join().unwrap();
    }
    let text = read(&dir, LOG_FILE_NAME);
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(lines.len(), 400);
    for line in lines {
        let (head, tail) = line.split_once(' ').unwrap();
        assert!(head.starts_with("writer-"));
        assert_eq!(tail, "x".repeat(2_000));
    }
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_unwritable_folder_is_swallowed() {
    let blocker = temp_dir("blocked");
    std::fs::write(&blocker, "a file, not a folder").unwrap();
    let log = RuntimeLog::new(blocker.join("logs"), MAX_FILE_BYTES);
    log.append("dropped");
    log.append("dropped again");
    std::fs::remove_file(&blocker).ok();
}

#[test]
fn formats_epoch_milliseconds_as_utc_iso() {
    assert_eq!(iso_utc(0), "1970-01-01T00:00:00.000Z");
    assert_eq!(iso_utc(1_709_210_096_789), "2024-02-29T12:34:56.789Z");
}
