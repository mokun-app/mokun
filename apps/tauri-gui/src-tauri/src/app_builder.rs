//! How the app is assembled around the command list: menu, plugins, managed
//! state, URI schemes, setup and the event hooks.

use tauri::webview::{PageLoadEvent, PageLoadPayload};
use tauri::{
    App, AppHandle, Builder, Emitter, Manager, RunEvent, Webview, Window, WindowEvent, Wry,
};

use crate::app_state::AppState;
#[cfg(any(windows, target_os = "linux"))]
use crate::media_permission;
use crate::runtime_lifecycle::stop_owned_processes_on_exit;
use crate::scheme_responses::{design_preview_response, media_response};
use crate::{
    app_update, artifact_export, chat_attachments, companion, deep_link, design_preview, desktop,
    file_open, import_assistants, keep_alive, mcp_app_view, mcp_bundle, media_stream,
    speech_bridge, terminal_runtimes, tray,
};

/// WebKitGTK's accelerated rendering paths need a working EGL/GL driver. On
/// VMs, arm64 GPUs, and Wayland sessions without a usable EGL display, WebKit
/// aborts the process with `EGL_BAD_PARAMETER`/`EGL_NOT_INITIALIZED` before the
/// first frame. Disable the DMA-BUF renderer and accelerated compositing by
/// default so the app starts everywhere; opt back in with
/// `MOKUN_ENABLE_DMABUF=1` (or set the WebKit vars yourself).
#[cfg(target_os = "linux")]
fn apply_linux_webview_defaults() {
    if std::env::var_os("MOKUN_ENABLE_DMABUF").is_some() {
        return;
    }
    for key in [
        "WEBKIT_DISABLE_DMABUF_RENDERER",
        "WEBKIT_DISABLE_COMPOSITING_MODE",
    ] {
        if std::env::var_os(key).is_none() {
            std::env::set_var(key, "1");
        }
    }
}

#[cfg(not(target_os = "linux"))]
fn apply_linux_webview_defaults() {}

/// The whole app but its command list and context.
pub(crate) fn builder() -> Builder<Wry> {
    apply_linux_webview_defaults();
    let builder = with_menu(Builder::default());
    let builder = with_state(with_plugins(builder));
    with_uri_schemes(builder)
        .setup(|app| {
            set_up(app);
            Ok(())
        })
        .on_page_load(page_loaded)
        .on_window_event(window_event)
}

/// macOS keeps the OS menu bar. The frameless Windows/Linux window renders
/// the same command set in-window (`AppMenu.tsx`): a native menu would be
/// hidden (Windows) or stacked above the webview (GTK).
fn with_menu(builder: Builder<Wry>) -> Builder<Wry> {
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(desktop::build_menu)
        .on_menu_event(desktop::handle_menu_event);
    builder
}

fn with_plugins(builder: Builder<Wry>) -> Builder<Wry> {
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        // The app draws its own window chrome on every platform: a saved
        // `decorated: true` (an older build's state file) would add the OS
        // title bar above it, so decorations are never saved or restored.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        - tauri_plugin_window_state::StateFlags::DECORATIONS,
                )
                .build(),
        )
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // An autostart that fires while the app already runs must not pull its window forward;
            // a link it carries still does (`deep_link::forward`).
            if !tray::policy::is_background_launch(&argv) {
                desktop::focus_main_window(app);
            }
            deep_link::forward(app, deep_link::app_links_in(argv));
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![tray::BACKGROUND_ARG]),
        ))
}

fn with_state(builder: Builder<Wry>) -> Builder<Wry> {
    builder
        .manage(tray::TrayState::default())
        .manage(deep_link::DeepLinkState::default())
        .manage(app_update::AppUpdater::default())
        .manage(AppState::default())
        .manage(terminal_runtimes::TerminalRuntimes::default())
        .manage(companion::CompanionManager::default())
        .manage(keep_alive::KeepAliveRuntimes::default())
        .manage(mcp_app_view::McpAppViews::default())
        .manage(mcp_bundle::McpBundlePaths::default())
        .manage(design_preview::DesignPreviews::default())
        .manage(artifact_export::ExportJobs::default())
        .manage(media_stream::MediaStreams::default())
        .manage(speech_bridge::SpeechStreams::default())
}

fn with_uri_schemes(builder: Builder<Wry>) -> Builder<Wry> {
    builder
        .register_uri_scheme_protocol(mcp_app_view::MCP_APP_SCHEME, |ctx, request| {
            let views = ctx.app_handle().state::<mcp_app_view::McpAppViews>();
            mcp_app_view::respond(&views, &request)
        })
        .register_asynchronous_uri_scheme_protocol(
            design_preview::DESIGN_SCHEME,
            |ctx, request, responder| {
                let app = ctx.app_handle().clone();
                let label = ctx.webview_label().to_owned();
                tauri::async_runtime::spawn(async move {
                    responder.respond(design_preview_response(&app, &label, &request).await);
                });
            },
        )
        .register_asynchronous_uri_scheme_protocol(
            media_stream::MEDIA_SCHEME,
            |ctx, request, responder| {
                let app = ctx.app_handle().clone();
                let label = ctx.webview_label().to_owned();
                // Disk reads stay off the webview's thread.
                tauri::async_runtime::spawn_blocking(move || {
                    let streams = app.state::<media_stream::MediaStreams>();
                    responder.respond(media_response(&streams, &label, &request));
                });
            },
        )
}

fn set_up(app: &mut App<Wry>) {
    #[cfg(target_os = "linux")]
    design_preview::enable_cors_on_linux(app.handle());
    #[cfg(target_os = "linux")]
    media_permission::allow_microphone_on_linux(app.handle());
    #[cfg(windows)]
    media_permission::allow_microphone_on_windows(app.handle());
    companion::restore_on_launch(app.handle());
    tray::init(app.handle());
    deep_link::init(app.handle());
    if let Ok(cache) = app.path().app_cache_dir() {
        file_open::sweep_page_copies(&cache);
    }
    app_update::start(app.handle());
    #[cfg(not(target_os = "macos"))]
    desktop::fit_main_window_to_screen(app.handle());
    #[cfg(not(target_os = "macos"))]
    desktop::make_main_window_native(app.handle());
}

/// A (re)loading main webview has no listener until it drains the queue again; one that
/// survived a plain navigation is told to drain when the page has loaded.
fn page_loaded(webview: &Webview<Wry>, payload: &PageLoadPayload<'_>) {
    if webview.label() != "main" {
        return;
    }
    match payload.event() {
        PageLoadEvent::Started => webview
            .app_handle()
            .state::<deep_link::DeepLinkState>()
            .rearm(),
        PageLoadEvent::Finished => {
            let _ = webview.app_handle().emit(deep_link::REARM_EVENT, ());
        }
    }
}

fn window_event(window: &Window<Wry>, event: &WindowEvent) {
    chat_attachments::handle_window_event(window, event);
    import_assistants::handle_window_event(window, event);
    tray::handle_window_event(window, event);
}

pub(crate) fn handle_run_event(app: &AppHandle<Wry>, event: RunEvent) {
    match event {
        RunEvent::ExitRequested { api, code, .. }
            if tray::should_prevent_exit(app, code.is_some()) =>
        {
            api.prevent_exit();
        }
        RunEvent::Exit => stop_owned_processes_on_exit(app),
        _ => {}
    }
}
