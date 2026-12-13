use std::time::{Duration, Instant};

use crate::keep_alive::{
    covered_by_foreground, same_path, tray_method_allowed, wants_chat_space, CrashLog,
    KeepAliveRuntimes, Restart, MAX_CRASHES, STABLE_AFTER,
};

fn ids(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| (*value).to_owned()).collect()
}

#[tokio::test]
async fn stopping_an_empty_set_is_a_no_op() {
    KeepAliveRuntimes::default().stop_all().await;
}

#[test]
fn a_workspace_that_never_crashed_starts_at_once() {
    assert_eq!(
        CrashLog::default().verdict("a", Instant::now()),
        Restart::Now
    );
}

#[test]
fn a_crashed_runtime_waits_then_backs_off_longer() {
    let mut log = CrashLog::default();
    let start = Instant::now();
    log.note_exit("a", Duration::from_secs(1), start);
    assert_eq!(log.verdict("a", start), Restart::Wait);
    assert_eq!(
        log.verdict("a", start + Duration::from_secs(6)),
        Restart::Now
    );
    log.note_exit("a", Duration::from_secs(1), start + Duration::from_secs(6));
    // The second wait is twice the first.
    assert_eq!(
        log.verdict("a", start + Duration::from_secs(6 + 9)),
        Restart::Wait
    );
    assert_eq!(
        log.verdict("a", start + Duration::from_secs(6 + 11)),
        Restart::Now
    );
}

#[test]
fn repeated_crashes_end_in_giving_up_and_a_note() {
    let mut log = CrashLog::default();
    let now = Instant::now();
    for _ in 0..MAX_CRASHES {
        log.note_start_failure("a", now);
    }
    assert_eq!(
        log.verdict("a", now + Duration::from_secs(3600)),
        Restart::GiveUp
    );
    assert_eq!(log.given_up(&ids(&["a", "b"])), ids(&["a"]));
}

#[test]
fn a_runtime_that_lived_long_starts_the_count_over() {
    let mut log = CrashLog::default();
    let now = Instant::now();
    for _ in 0..MAX_CRASHES - 1 {
        log.note_exit("a", Duration::from_secs(1), now);
    }
    log.note_exit("a", STABLE_AFTER, now);
    assert_ne!(
        log.verdict("a", now + Duration::from_secs(3600)),
        Restart::GiveUp
    );
}

#[test]
fn a_workspace_dropped_from_the_wanted_list_is_forgiven() {
    let mut log = CrashLog::default();
    let now = Instant::now();
    for _ in 0..MAX_CRASHES {
        log.note_start_failure("a", now);
    }
    log.forget_unwanted(&ids(&["b"]));
    assert_eq!(log.verdict("a", now), Restart::Now);
}

#[test]
fn a_crashed_runtime_is_due_again_once_its_backoff_is_over() {
    let mut log = CrashLog::default();
    let start = Instant::now();
    assert!(
        !log.restart_due("a", start),
        "never crashed: nothing to restart"
    );
    log.note_exit("a", Duration::from_secs(1), start);
    assert!(!log.restart_due("a", start), "backing off");
    assert!(log.restart_due("a", start + Duration::from_secs(6)));
}

#[test]
fn a_runtime_the_shell_gave_up_on_is_never_due() {
    let mut log = CrashLog::default();
    let now = Instant::now();
    for _ in 0..MAX_CRASHES {
        log.note_start_failure("a", now);
    }
    assert!(!log.restart_due("a", now + Duration::from_secs(3600)));
}

#[test]
fn a_chat_runtime_being_started_covers_the_chat_space() {
    // Nothing is in front yet, but a foreground chat is starting: no background twin.
    assert!(covered_by_foreground(None, true, "chat", "/data/chat"));
    assert!(!covered_by_foreground(None, false, "chat", "/data/chat"));
    // A pending chat start says nothing about code projects.
    assert!(!covered_by_foreground(None, true, "code", "/work/a"));
}

#[test]
fn the_foreground_runtime_covers_its_own_surface() {
    let code = Some(("/work/a", "code"));
    assert!(covered_by_foreground(code, false, "code", "/work/a"));
    assert!(!covered_by_foreground(code, false, "code", "/work/b"));
    assert!(!covered_by_foreground(code, false, "chat", "/data/chat"));
    let chat = Some(("/other", "chat"));
    assert!(covered_by_foreground(chat, false, "chat", "/data/chat"));
}

#[test]
fn the_tray_reaches_only_the_agent_methods() {
    assert!(tray_method_allowed("setAgentsPaused"));
    assert!(tray_method_allowed("runAgent"));
    assert!(tray_method_allowed("listAgents"));
    assert!(!tray_method_allowed("deleteAgent"));
    assert!(!tray_method_allowed("shell"));
}

#[test]
fn windows_paths_compare_by_folder_not_by_spelling() {
    assert!(same_path("C:\\Work\\App", "c:/work/app/"));
    assert!(same_path("\\\\Srv\\Share", "\\\\srv\\share"));
    assert!(!same_path("/work/App", "/work/app"));
    assert!(same_path("/work/app/", "/work/app"));
    assert!(same_path("/", "/"));
    let code = Some(("C:\\Work\\A", "code"));
    assert!(covered_by_foreground(code, false, "code", "c:/work/a"));
}

#[test]
fn the_chat_space_is_wanted_while_the_companion_runs() {
    assert!(wants_chat_space(false, true));
    assert!(wants_chat_space(true, false));
    assert!(!wants_chat_space(false, false));
}
