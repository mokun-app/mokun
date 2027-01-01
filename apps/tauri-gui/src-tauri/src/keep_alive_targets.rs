//! Which workspace a runtime already serves: path identity and foreground cover. Where the
//! background runtimes listen.

use super::KeepAliveRuntimes;
use crate::runtime_pool::Endpoint;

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

impl KeepAliveRuntimes {
    /// Where the background code runtimes listen: the Code sidebar asks them for their chats' activity.
    pub async fn code_endpoints(&self) -> Vec<Endpoint> {
        self.endpoints_where(|surface| surface == "code").await
    }

    /// Every background runtime, the chat space's included.
    pub async fn endpoints(&self) -> Vec<Endpoint> {
        self.endpoints_where(|_| true).await
    }

    async fn endpoints_where(&self, keep: impl Fn(&str) -> bool) -> Vec<Endpoint> {
        let inner = self.inner.lock().await;
        inner
            .running
            .values()
            .filter(|background| keep(background.surface))
            .map(|background| Endpoint {
                workspace: background.path.clone(),
                port: background.process.payload().port,
                token: background.process.payload().token.clone(),
            })
            .collect()
    }
}
