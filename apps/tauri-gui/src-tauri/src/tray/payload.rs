//! What the webview sends the tray: the already-localized menu (the renderer
//! owns every string; Rust keeps no second table) plus the two facts that
//! drive native behaviour.

use serde::Deserialize;

const MAX_ITEMS: usize = 40;
const MAX_CHILDREN: usize = 8;
const MAX_TEXT: usize = 120;
/// Ids name the run or agent they act on (project id and handle), so they run longer than a label.
const MAX_ID: usize = 512;

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TrayMenuItem {
    /// A click is forwarded to the webview as `tray-action` with this id.
    Item {
        id: String,
        text: String,
    },
    Header {
        text: String,
    },
    Separator,
    Submenu {
        text: String,
        children: Vec<TrayMenuItem>,
    },
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrayNotice {
    pub title: String,
    pub body: String,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrayPayload {
    /// `agentsStatus.keepAlive`.
    pub keep_alive: bool,
    /// `agentsStatus.waiting` is not empty: draw the dot icon.
    pub attention: bool,
    /// `agentsStatus.paused`: every agent is paused, so "Resume" must stay reachable.
    #[serde(default)]
    pub paused: bool,
    pub tooltip: String,
    pub open_label: String,
    pub quit_label: String,
    pub items: Vec<TrayMenuItem>,
    /// Shown by the XDG Background portal's permission prompt.
    pub background_reason: String,
    /// One-time notice when closing minimizes because no tray host exists.
    pub fallback_notice: TrayNotice,
}

fn clip(text: &str) -> String {
    text.chars().take(MAX_TEXT).collect()
}

fn clip_id(id: &str) -> String {
    id.chars().take(MAX_ID).collect()
}

fn clean(items: Vec<TrayMenuItem>, limit: usize) -> Vec<TrayMenuItem> {
    items
        .into_iter()
        .take(limit)
        .map(|item| match item {
            TrayMenuItem::Item { id, text } => TrayMenuItem::Item {
                id: clip_id(&id),
                text: clip(&text),
            },
            TrayMenuItem::Header { text } => TrayMenuItem::Header { text: clip(&text) },
            TrayMenuItem::Separator => TrayMenuItem::Separator,
            TrayMenuItem::Submenu { text, children } => TrayMenuItem::Submenu {
                text: clip(&text),
                children: clean(children, MAX_CHILDREN),
            },
        })
        .collect()
}

impl TrayPayload {
    /// The app keeps running (tray, hidden window) for this state.
    pub fn stays_alive(&self) -> bool {
        super::policy::stays_alive(self.keep_alive, self.attention, self.paused)
    }

    /// Bounds a payload from the webview: item count, nesting and text length.
    pub fn bounded(mut self) -> Self {
        self.items = clean(std::mem::take(&mut self.items), MAX_ITEMS);
        self.tooltip = clip(&self.tooltip);
        self.open_label = clip(&self.open_label);
        self.quit_label = clip(&self.quit_label);
        self
    }
}
