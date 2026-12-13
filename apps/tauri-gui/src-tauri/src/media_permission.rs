//! Microphone access for the webview (talk mode captures with `getUserMedia`).
//!
//! Threat class `desktop`: no command, no renderer input. The shell answers the engine's
//! permission request itself, for the app's own origin and for the microphone only; every
//! other request (camera, screen, location, notifications, any other origin or frame) keeps
//! the engine's default.
//!
//! - Linux (WebKitGTK): media streams ship OFF and the engine has no prompt, so
//!   `getUserMedia` is refused unless the shell switches `enable-media-stream` and
//!   `enable-webaudio` on and answers the `permission-request` signal. Only a
//!   `UserMediaPermissionRequest` for an audio device and no video device is allowed,
//!   and only while the main frame is the app's page. The same request from a frame
//!   cannot be told apart here, which is why no frame the app embeds carries
//!   `allow="microphone"`: a cross-origin frame is refused by the page's permissions policy
//!   before WebKit asks.
//! - Windows (WebView2): without a handler WebView2 shows its own prompt for the page's
//!   origin and remembers a refusal for good, with no way back inside the app. The user's
//!   click on "Speak" (and the terms they accepted) is the consent, and Windows' own
//!   microphone privacy switch still gates the device, so the shell allows
//!   `COREWEBVIEW2_PERMISSION_KIND_MICROPHONE` for the app's origin.
//! - macOS (dev target): WKWebView asks through the system prompt; the bundle's
//!   `Info.plist` carries `NSMicrophoneUsageDescription`.

use url::Url;

/// Origins the app's own page is served from: `tauri://localhost` (macOS, Linux),
/// `http(s)://tauri.localhost` (Windows) and, in a debug build, the Vite dev server.
pub fn is_app_origin(uri: &str, allow_dev_server: bool) -> bool {
    let Ok(url) = Url::parse(uri) else {
        return false;
    };
    let host = url.host_str().unwrap_or_default();
    match url.scheme() {
        "tauri" => host == "localhost",
        "http" | "https" => {
            host == "tauri.localhost"
                || (allow_dev_server
                    && url.scheme() == "http"
                    && host == "localhost"
                    && url.port() == Some(DEV_SERVER_PORT))
        }
        _ => false,
    }
}

/// `build.devUrl` of `tauri.conf.json`.
const DEV_SERVER_PORT: u16 = 1420;

/// Switches media capture on in WebKitGTK and answers its microphone requests.
#[cfg(target_os = "linux")]
pub fn allow_microphone_on_linux(app: &tauri::AppHandle) {
    use tauri::Manager;
    use webkit2gtk::glib::prelude::Cast;
    use webkit2gtk::{
        PermissionRequestExt, SettingsExt, UserMediaPermissionRequest,
        UserMediaPermissionRequestExt, WebViewExt,
    };
    let Some(window) = app.get_webview_window(crate::desktop::MAIN_WINDOW_LABEL) else {
        return;
    };
    if let Err(error) = window.with_webview(|webview| {
        let view = webview.inner();
        if let Some(settings) = WebViewExt::settings(&view) {
            settings.set_enable_media_stream(true);
            settings.set_enable_webaudio(true);
        }
        view.connect_permission_request(|view, request| {
            let Some(media) = request.downcast_ref::<UserMediaPermissionRequest>() else {
                return false;
            };
            let from_app = view
                .uri()
                .is_some_and(|uri| is_app_origin(uri.as_str(), cfg!(debug_assertions)));
            if from_app && media.is_for_audio_device() && !media.is_for_video_device() {
                request.allow();
                return true;
            }
            false
        });
    }) {
        eprintln!("[media-permission] WebKitGTK setup failed: {error}");
    }
}

/// Allows the microphone for the app's origin in WebView2.
#[cfg(windows)]
pub fn allow_microphone_on_windows(app: &tauri::AppHandle) {
    use tauri::Manager;
    let Some(window) = app.get_webview_window(crate::desktop::MAIN_WINDOW_LABEL) else {
        return;
    };
    if let Err(error) = window.with_webview(|webview| allow_microphone(&webview.controller())) {
        eprintln!("[media-permission] WebView2 setup failed: {error}");
    }
}

#[cfg(windows)]
fn allow_microphone(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
        COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    };
    use webview2_com::{take_pwstr, PermissionRequestedEventHandler};
    // SAFETY: COM calls on the live controller of this window, made on its UI thread
    // (`with_webview` runs the closure there); the handler runs on the same thread.
    unsafe {
        let Ok(core) = controller.CoreWebView2() else {
            return;
        };
        let handler = PermissionRequestedEventHandler::create(Box::new(|_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            args.PermissionKind(&mut kind)?;
            if kind != COREWEBVIEW2_PERMISSION_KIND_MICROPHONE {
                return Ok(());
            }
            let mut uri = windows_core::PWSTR::null();
            args.Uri(&mut uri)?;
            if is_app_origin(&take_pwstr(uri), cfg!(debug_assertions)) {
                args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
            }
            Ok(())
        }));
        let mut token = 0i64;
        if let Err(error) = core.add_PermissionRequested(&handler, &mut token) {
            eprintln!("[media-permission] WebView2 handler failed: {error}");
        }
    }
}
