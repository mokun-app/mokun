//! Which workspace a runtime already serves: path identity and foreground cover.

/// Whether two workspace paths name the same folder: separators and trailing slashes aside, and
/// case too for a Windows path (drive letter or UNC).
pub fn same_path(first: &str, second: &str) -> bool {
    fn normal(path: &str) -> String {
        let slashed = path.replace('\\', "/");
        let trimmed = if slashed.len() > 1 {
            slashed.trim_end_matches('/')
        } else {
            slashed.as_str()
        };
        let drive =
            path.as_bytes().get(1) == Some(&b':') && path.as_bytes()[0].is_ascii_alphabetic();
        if drive || path.starts_with("\\\\") {
            trimmed.to_lowercase()
        } else {
            trimmed.to_owned()
        }
    }
    normal(first) == normal(second)
}

/// Whether the foreground runtime (path, surface) already serves `target`.
/// One chat runtime serves every chat project: any foreground chat covers the space.
pub fn covered_by_foreground(foreground: Option<(&str, &str)>, surface: &str, path: &str) -> bool {
    foreground.is_some_and(|(foreground_path, foreground_surface)| {
        foreground_surface == surface && (surface == "chat" || same_path(foreground_path, path))
    })
}

// A child of the keep-alive owner, so it sees the kept set.
#[cfg(test)]
#[path = "keep_alive_attached_test.rs"]
mod attached_tests;
