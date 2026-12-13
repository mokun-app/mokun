//! Tray menu from the webview's payload: its items, then Open and Quit.

use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};

use super::payload::{TrayMenuItem, TrayPayload};
use super::policy::escape_mnemonic;

/// Menu ids the shell handles itself; every other id goes to the webview.
pub const OPEN_ID: &str = "mokun-tray:open";
pub const QUIT_ID: &str = "mokun-tray:quit";

/// Windows reads `&` in a menu label as a mnemonic marker.
fn label(text: &str) -> String {
    if cfg!(windows) {
        escape_mnemonic(text)
    } else {
        text.to_owned()
    }
}

fn append<R: Runtime>(
    app: &AppHandle<R>,
    menu: &Menu<R>,
    items: &[TrayMenuItem],
) -> tauri::Result<()> {
    for item in items {
        match item {
            TrayMenuItem::Item { id, text } => menu.append(&MenuItem::with_id(
                app,
                id,
                label(text),
                true,
                None::<&str>,
            )?)?,
            TrayMenuItem::Header { text } => {
                menu.append(&MenuItem::new(app, label(text), false, None::<&str>)?)?
            }
            TrayMenuItem::Separator => menu.append(&PredefinedMenuItem::separator(app)?)?,
            TrayMenuItem::Submenu { text, children } => {
                let built: Vec<MenuItem<R>> = children
                    .iter()
                    .filter_map(|child| match child {
                        TrayMenuItem::Item { id, text } => {
                            MenuItem::with_id(app, id, label(text), true, None::<&str>).ok()
                        }
                        _ => None,
                    })
                    .collect();
                let refs: Vec<&dyn IsMenuItem<R>> = built
                    .iter()
                    .map(|item| item as &dyn IsMenuItem<R>)
                    .collect();
                menu.append(&Submenu::with_items(app, label(text), true, &refs)?)?
            }
        }
    }
    Ok(())
}

pub fn build<R: Runtime>(app: &AppHandle<R>, payload: &TrayPayload) -> tauri::Result<Menu<R>> {
    let menu = Menu::new(app)?;
    append(app, &menu, &payload.items)?;
    if !payload.items.is_empty() {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    menu.append(&MenuItem::with_id(
        app,
        OPEN_ID,
        label(&payload.open_label),
        true,
        None::<&str>,
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        QUIT_ID,
        label(&payload.quit_label),
        true,
        None::<&str>,
    )?)?;
    Ok(menu)
}
