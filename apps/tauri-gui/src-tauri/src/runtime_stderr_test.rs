use super::runtime_stderr::*;

#[test]
fn keeps_the_latest_lines_in_order() {
    let mut recent = RecentStderr::default();
    for index in 0..(RECENT_STDERR_LINES + 5) {
        recent.push(&format!("line {index}"));
    }
    let text = recent.text();
    let kept: Vec<&str> = text.lines().collect();
    assert_eq!(kept.len(), RECENT_STDERR_LINES);
    assert_eq!(kept.first(), Some(&"line 5"));
    assert_eq!(
        kept.last().copied(),
        Some(format!("line {}", RECENT_STDERR_LINES + 4).as_str())
    );
}

#[test]
fn drops_blank_lines_and_trailing_whitespace() {
    let mut recent = RecentStderr::default();
    recent.push("Error: cannot open the memory store\r");
    recent.push("   ");
    recent.push("");
    assert_eq!(recent.text(), "Error: cannot open the memory store");
}

#[test]
fn caps_the_kept_bytes() {
    let mut recent = RecentStderr::default();
    let line = "x".repeat(RECENT_STDERR_MAX_BYTES / 2);
    recent.push("first");
    recent.push(&line);
    recent.push(&line);
    let text = recent.text();
    assert!(!text.contains("first"));
    assert!(text.len() <= RECENT_STDERR_MAX_BYTES + 1);
}

#[test]
fn cuts_a_runaway_line_on_a_character_boundary() {
    let mut recent = RecentStderr::default();
    recent.push(&"ä".repeat(RECENT_STDERR_MAX_BYTES));
    let text = recent.text();
    assert!(text.len() <= RECENT_STDERR_MAX_BYTES);
    assert!(text.chars().all(|c| c == 'ä'));
}

#[tokio::test]
async fn a_byte_that_is_not_utf8_does_not_end_the_drain() {
    let pipe: &[u8] = b"first\r\nZugriff \xfc verweigert\nafter\nno newline";
    let mut lines = Vec::new();
    drain_lossy_lines(pipe, |line| lines.push(line.to_owned())).await;
    assert_eq!(
        lines,
        [
            "first",
            "Zugriff \u{fffd} verweigert",
            "after",
            "no newline"
        ]
    );
}
