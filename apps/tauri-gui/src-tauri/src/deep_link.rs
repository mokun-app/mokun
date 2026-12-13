//! `mokun://…` links from outside the app (`mokun://agent/run?name=…`). The
//! shell receives them from the OS (the deep-link plugin, or the arguments a
//! second launch hands to the running instance) and forwards the URL text to
//! the webview, which parses it, asks the user and starts the run. A link that
//! arrives before the webview is listening waits until it drains them.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, Runtime, State};

const PREFIX: &str = "mokun://";
/// The event the webview listens to (`infrastructure/tauri/deep-link-bridge.ts`).
pub const EVENT: &str = "deep-link-url";
/// Tells a listening webview that the shell queues links again (a navigation that was not a reload):
/// it drains once more.
pub const REARM_EVENT: &str = "deep-link-rearm";

/// Links kept for a webview that is not listening yet; the oldest go first.
/// @provenance design A person opens a handful of links before the window is up; more is a loop.
const MAX_WAITING: usize = 16;

#[derive(Default)]
struct Queue {
    /// The webview has drained once and listens: links go out as events.
    listening: bool,
    waiting: Vec<String>,
}

#[derive(Default)]
pub struct DeepLinkState {
    queue: Mutex<Queue>,
}

impl DeepLinkState {
    /// The URL to emit now, or none when it has to wait for the webview.
    pub(crate) fn route(&self, url: String) -> Option<String> {
        let mut queue = self.queue.lock().unwrap_or_else(|e| e.into_inner());
        if queue.listening {
            Some(url)
        } else {
            if queue.waiting.len() >= MAX_WAITING {
                queue.waiting.remove(0);
            }
            queue.waiting.push(url);
            None
        }
    }

    /// The webview is loading (first load or a reload): its listener is gone until it drains
    /// again, so links wait instead of going out as events nobody receives.
    pub(crate) fn rearm(&self) {
        self.queue
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .listening = false;
    }

    /// Everything that waited; links go out as events from now on.
    pub(crate) fn drain(&self) -> Vec<String> {
        let mut queue = self.queue.lock().unwrap_or_else(|e| e.into_inner());
        queue.listening = true;
        std::mem::take(&mut queue.waiting)
    }
}

/// Whether `text` is a link of this app's scheme.
pub fn is_app_link(text: &str) -> bool {
    text.get(..PREFIX.len())
        .is_some_and(|head| head.eq_ignore_ascii_case(PREFIX))
}

/// The app links among process arguments (a second launch carries the URL).
pub fn app_links_in(args: impl IntoIterator<Item = String>) -> Vec<String> {
    args.into_iter().filter(|arg| is_app_link(arg)).collect()
}

/// Forwards app links to the webview and brings the window forward.
pub fn forward<R: Runtime>(app: &AppHandle<R>, urls: impl IntoIterator<Item = String>) {
    let state = app.state::<DeepLinkState>();
    let mut any = false;
    for url in urls.into_iter().filter(|url| is_app_link(url)) {
        any = true;
        if let Some(url) = state.route(url) {
            if let Err(error) = app.emit(EVENT, url) {
                eprintln!("deep link could not reach the webview: {error}");
            }
        }
    }
    if any {
        crate::desktop::focus_main_window(app);
    }
}

/// Registers the scheme handlers: links opened while running (all platforms),
/// the link this process was launched with, and the scheme itself where the
/// installer may not have (an AppImage, a portable build).
pub fn init<R: Runtime>(app: &AppHandle<R>) {
    use tauri_plugin_deep_link::DeepLinkExt;
    let handle = app.clone();
    app.deep_link().on_open_url(move |event| {
        forward(&handle, event.urls().into_iter().map(|url| url.to_string()));
    });
    match app.deep_link().get_current() {
        Ok(Some(urls)) => forward(app, urls.into_iter().map(|url| url.to_string())),
        Ok(None) => {}
        Err(error) => eprintln!("deep link launch url unreadable: {error}"),
    }
    #[cfg(any(windows, target_os = "linux"))]
    if let Err(error) = app.deep_link().register_all() {
        eprintln!("deep link scheme not registered: {error}");
    }
}

/// The webview is listening: the links that arrived before it, then events.
#[tauri::command]
pub fn take_pending_deep_links(state: State<'_, DeepLinkState>) -> Vec<String> {
    state.drain()
}
