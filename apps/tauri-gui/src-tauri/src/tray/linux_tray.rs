//! The Linux tray as a StatusNotifierItem (ksni): the symbolic icon by theme
//! name + `IconThemePath` (hosts that recolour symbolic icons — GNOME's
//! AppIndicator extension, Plasma — match their panel), an ARGB pixmap for
//! hosts that ignore names, `NeedsAttention` + the attention icon while a run
//! waits, and the menu through ksni's model. Host detection and the fallback
//! stay in `host` / `linux` / `mod`.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use ksni::blocking::{Handle, TrayMethods};
use ksni::menu::{StandardItem, SubMenu};
use ksni::{Icon, MenuItem, Status, ToolTip, Tray};

use super::event::TrayEvent;
use super::icons::{decode_rgba, rgba_to_argb};
use super::payload::{TrayMenuItem, TrayPayload};
use super::policy::Tone;

const ICON_NAME: &str = "mokun-tray-symbolic";
const ATTENTION_ICON_NAME: &str = "mokun-tray-attention-symbolic";
/// Pixmap edges offered to hosts that ignore the icon name.
const PIXMAP_SIZES: [u32; 3] = [24, 32, 48];

pub type EventSink = Arc<dyn Fn(TrayEvent) + Send + Sync>;

/// `<resources>/tray-icons` (bundled hicolor tree), else the source tree's
/// `icons/tray` in a development build; empty when neither exists.
pub fn theme_path(resource_dir: Option<&Path>, dev_dir: &Path) -> String {
    let bundled = resource_dir.map(|dir| dir.join("tray-icons"));
    [bundled, Some(dev_dir.to_path_buf())]
        .into_iter()
        .flatten()
        .find(|dir| dir.join("hicolor").is_dir())
        .map(|dir: PathBuf| dir.to_string_lossy().into_owned())
        .unwrap_or_default()
}

struct MokunTray {
    attention: bool,
    tooltip: String,
    open_label: String,
    quit_label: String,
    items: Vec<TrayMenuItem>,
    pixmap: Vec<Icon>,
    attention_pixmap: Vec<Icon>,
    theme_path: String,
    sink: EventSink,
}

fn pixmaps(attention: bool, tone: Tone) -> Vec<Icon> {
    PIXMAP_SIZES
        .iter()
        .filter_map(|size| decode_rgba(attention, tone, *size))
        .map(|(rgba, width, height)| Icon {
            width: width as i32,
            height: height as i32,
            data: rgba_to_argb(&rgba),
        })
        .collect()
}

/// A literal underscore in a dbusmenu label would be read as a mnemonic.
fn label(text: &str) -> String {
    text.replace('_', "__")
}

fn entry(text: &str, id: String) -> MenuItem<MokunTray> {
    StandardItem {
        label: label(text),
        activate: Box::new(move |tray: &mut MokunTray| (tray.sink)(TrayEvent::Action(id.clone()))),
        ..Default::default()
    }
    .into()
}

fn menu_items(items: &[TrayMenuItem]) -> Vec<MenuItem<MokunTray>> {
    items
        .iter()
        .map(|item| match item {
            TrayMenuItem::Item { id, text } => entry(text, id.clone()),
            TrayMenuItem::Header { text } => StandardItem {
                label: label(text),
                enabled: false,
                ..Default::default()
            }
            .into(),
            TrayMenuItem::Separator => MenuItem::Separator,
            TrayMenuItem::Submenu { text, children } => SubMenu {
                label: label(text),
                submenu: menu_items(children),
                ..Default::default()
            }
            .into(),
        })
        .collect()
}

impl Tray for MokunTray {
    fn id(&self) -> String {
        "mokun".into()
    }

    fn title(&self) -> String {
        "Mokun".into()
    }

    fn status(&self) -> Status {
        if self.attention {
            Status::NeedsAttention
        } else {
            Status::Active
        }
    }

    fn icon_theme_path(&self) -> String {
        self.theme_path.clone()
    }

    fn icon_name(&self) -> String {
        ICON_NAME.into()
    }

    fn icon_pixmap(&self) -> Vec<Icon> {
        self.pixmap.clone()
    }

    fn attention_icon_name(&self) -> String {
        ATTENTION_ICON_NAME.into()
    }

    fn attention_icon_pixmap(&self) -> Vec<Icon> {
        self.attention_pixmap.clone()
    }

    fn tool_tip(&self) -> ToolTip {
        ToolTip {
            title: self.tooltip.clone(),
            ..Default::default()
        }
    }

    fn activate(&mut self, _x: i32, _y: i32) {
        (self.sink)(TrayEvent::Open);
    }

    fn menu(&self) -> Vec<MenuItem<Self>> {
        let mut menu = menu_items(&self.items);
        if !menu.is_empty() {
            menu.push(MenuItem::Separator);
        }
        menu.push(
            StandardItem {
                label: label(&self.open_label),
                activate: Box::new(|tray: &mut MokunTray| (tray.sink)(TrayEvent::Open)),
                ..Default::default()
            }
            .into(),
        );
        menu.push(
            StandardItem {
                label: label(&self.quit_label),
                activate: Box::new(|tray: &mut MokunTray| (tray.sink)(TrayEvent::Quit)),
                ..Default::default()
            }
            .into(),
        );
        menu
    }
}

/// The running StatusNotifierItem.
pub struct LinuxTray {
    handle: Handle<MokunTray>,
}

fn build(payload: &TrayPayload, tone: Tone, theme_path: String, sink: EventSink) -> MokunTray {
    let mut tray = MokunTray {
        attention: false,
        tooltip: String::new(),
        open_label: String::new(),
        quit_label: String::new(),
        items: Vec::new(),
        pixmap: Vec::new(),
        attention_pixmap: Vec::new(),
        theme_path,
        sink,
    };
    fill(&mut tray, payload, tone);
    tray
}

fn fill(tray: &mut MokunTray, payload: &TrayPayload, tone: Tone) {
    tray.attention = payload.attention;
    tray.tooltip = payload.tooltip.clone();
    tray.open_label = payload.open_label.clone();
    tray.quit_label = payload.quit_label.clone();
    tray.items = payload.items.clone();
    tray.pixmap = pixmaps(false, tone);
    tray.attention_pixmap = pixmaps(true, tone);
}

impl LinuxTray {
    /// Registers the item; fails (no host, no bus) with a message. Inside a
    /// Flatpak the item cannot own its well-known name.
    pub fn spawn(
        payload: &TrayPayload,
        tone: Tone,
        theme_path: String,
        flatpak: bool,
        sink: EventSink,
    ) -> Result<Self, String> {
        build(payload, tone, theme_path, sink)
            .disable_dbus_name(flatpak)
            .spawn()
            .map(|handle| Self { handle })
            .map_err(|error| error.to_string())
    }

    /// Applies a newer payload; `false` when the service has shut down.
    pub fn update(&self, payload: &TrayPayload, tone: Tone) -> bool {
        self.handle
            .update(|tray| fill(tray, payload, tone))
            .is_some()
    }

    pub fn is_closed(&self) -> bool {
        self.handle.is_closed()
    }

    pub fn shutdown(self) {
        self.handle.shutdown().wait();
    }
}
