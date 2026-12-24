//! Terminal shells: which runtimes a shell the user typed into holds.

use serde_json::json;

use crate::terminal_runtimes::TerminalRuntimes;

fn started(terminals: &TerminalRuntimes, handle: &str, task: &str) {
    terminals.track(
        handle,
        "startInspectorShellTask",
        &json!({}),
        &json!({ "success": true, "taskId": task }),
    );
}

#[test]
fn a_runtime_keeps_one_handle_and_a_restarted_one_gets_its_own() {
    let terminals = TerminalRuntimes::default();
    let first = terminals.pin(4100, "alpha");
    assert_eq!(terminals.pin(4100, "alpha"), first);
    assert_ne!(terminals.pin(4100, "beta"), first);
}

#[test]
fn only_a_typed_into_shell_holds_its_runtime_until_it_ends_or_is_killed() {
    let terminals = TerminalRuntimes::default();
    let handle = terminals.pin(4100, "alpha");
    assert!(!terminals.holds(4100, "alpha"));
    started(&terminals, &handle, "one");
    started(&terminals, &handle, "two");
    // Idle shells hold nothing, and a write the terminal made by itself changes that not.
    assert!(!terminals.holds(4100, "alpha"));
    terminals.typed(&handle, &json!({ "taskId": "unknown" }));
    assert!(!terminals.holds(4100, "alpha"));
    terminals.typed(&handle, &json!({ "taskId": "one" }));
    terminals.typed(&handle, &json!({ "taskId": "two" }));
    assert!(terminals.holds(4100, "alpha"));
    assert!(!terminals.holds(4100, "beta"));
    let running = json!({ "success": true, "status": "running" });
    let task = json!({ "taskId": "one" });
    terminals.track(&handle, "readInspectorShellTask", &task, &running);
    terminals.track(
        &handle,
        "readInspectorShellTask",
        &task,
        &json!({ "success": true, "status": "completed" }),
    );
    assert!(terminals.holds(4100, "alpha"));
    terminals.track(
        &handle,
        "killInspectorShellTask",
        &json!({ "taskId": "two" }),
        &json!(null),
    );
    assert!(!terminals.holds(4100, "alpha"));
}

#[test]
fn a_shell_that_did_not_start_holds_nothing() {
    let terminals = TerminalRuntimes::default();
    let handle = terminals.pin(4100, "alpha");
    terminals.track(
        &handle,
        "startInspectorShellTask",
        &json!({}),
        &json!({ "success": false, "error": "no pty" }),
    );
    assert!(!terminals.holds(4100, "alpha"));
}
