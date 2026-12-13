//! What a click on the tray asks of the shell.

pub enum TrayEvent {
    Open,
    Quit,
    /// A payload item id for the webview.
    Action(String),
}
