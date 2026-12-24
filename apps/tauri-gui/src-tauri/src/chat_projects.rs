//! Chat and design projects for the start screen, read before any runtime is
//! connected (Swift `WelcomeRecentEntry.merged` reads the same index from disk).
//!
//! The runtime is the one writer of `<data root>/Chat Projects/index.json`
//! (`packages/runtime/src/chat/chat-project-index.ts`, atomic rename). This module
//! only reads it: a missing or corrupt index, or a record without an id or
//! name, lists as nothing — never an error, never a rewrite.

use std::fs;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

/// What the start screen needs of one project record. Both stamps are ms epoch:
/// the record's `updatedAt` is in seconds (runtime `nowSeconds`, the Swift
/// model) and is converted here; `lastViewedAt` is already ms
/// (`markChatProjectViewed`).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatProjectRecent {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root_path: Option<String>,
    /// `updatedAt ?? createdAt` in ms; 0 when the record carries neither.
    pub updated_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_viewed_at: Option<u64>,
    /// The record carries a `design` fact: a Design tab project.
    pub is_design: bool,
}

pub fn index_path(data_root: &Path) -> std::path::PathBuf {
    data_root.join("Chat Projects").join("index.json")
}

/// Every readable project record of the index, in index order.
pub fn list(data_root: &Path) -> Vec<ChatProjectRecent> {
    let Ok(bytes) = fs::read(index_path(data_root)) else {
        return Vec::new();
    };
    serde_json::from_slice::<Value>(&bytes)
        .map(|index| recents_from_index(&index))
        .unwrap_or_default()
}

pub fn recents_from_index(index: &Value) -> Vec<ChatProjectRecent> {
    index
        .get("projects")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(recent_of)
        .collect()
}

fn recent_of(record: &Value) -> Option<ChatProjectRecent> {
    let text = |key: &str| {
        record
            .get(key)
            .and_then(Value::as_str)
            .filter(|value| !value.trim().is_empty())
            .map(str::to_owned)
    };
    let stamp = |key: &str| {
        record
            .get(key)
            .and_then(Value::as_f64)
            .filter(|value| value.is_finite() && *value > 0.0)
    };
    let updated_seconds = stamp("updatedAt").or_else(|| stamp("createdAt"));
    Some(ChatProjectRecent {
        id: text("id")?,
        name: text("name")?,
        root_path: text("rootPath"),
        updated_at: updated_seconds.map_or(0, |seconds| (seconds * 1000.0).round() as u64),
        last_viewed_at: stamp("lastViewedAt").map(|ms| ms.round() as u64),
        is_design: record.get("design").is_some_and(|design| !design.is_null()),
    })
}
