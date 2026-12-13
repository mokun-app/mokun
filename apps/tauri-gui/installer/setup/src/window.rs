//! The installer window: a frameless tao window hosting the web UI in
//! `ui/index.html`, which talks to this module over wry's IPC channel.

use std::sync::{Arc, Mutex};
use std::thread;

use mokun_install::{Phase, Progress, ProgressEvent};
use serde::Deserialize;
use serde_json::json;
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::window::WindowBuilder;
use wry::{WebContext, WebViewBuilder};

use crate::jobs::{self, InstallOptions};
use crate::{os, Mode, Plan};

/// `ui/index.html` with the files it names embedded (build.rs).
const UI: &str = include_str!(concat!(env!("OUT_DIR"), "/index.html"));
/// The layout the UI is designed at; smaller screens get the same layout scaled down.
const DESIGN_SIZE: (f64, f64) = (920.0, 600.0);
/// Share of the screen the window may take (leaves room for the taskbar and a margin).
const SCREEN_SHARE: f64 = 0.86;

/// The design size, shrunk with its aspect ratio kept to fit the primary screen.
fn window_size(screen: Option<LogicalSize<f64>>) -> LogicalSize<f64> {
    let (width, height) = DESIGN_SIZE;
    let scale = screen.map_or(1.0, |s| {
        (s.width * SCREEN_SHARE / width)
            .min(s.height * SCREEN_SHARE / height)
            .min(1.0)
    });
    LogicalSize::new(width * scale, height * scale)
}

#[derive(Debug)]
enum UserEvent {
    Script(String),
    Ui(UiMessage),
    JobFinished,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum UiMessage {
    Install {
        #[serde(rename = "desktopShortcut")]
        desktop_shortcut: bool,
    },
    Uninstall {
        #[serde(rename = "removeData")]
        remove_data: bool,
    },
    Launch,
    Close,
    Minimize,
    Drag,
}

struct UiProgress(Mutex<EventLoopProxy<UserEvent>>);

impl UiProgress {
    fn send(&self, event: serde_json::Value) {
        let script = format!("window.mokun && window.mokun.emit({event})");
        if let Ok(proxy) = self.0.lock() {
            let _ = proxy.send_event(UserEvent::Script(script));
        }
    }
}

impl Progress for UiProgress {
    fn report(&self, event: ProgressEvent) {
        let phase = match event.phase {
            Phase::Download => "download",
            Phase::Unpack => "unpack",
            Phase::Reuse => "reuse",
            Phase::Finish => "finish",
        };
        self.send(json!({ "type": "progress", "phase": phase, "component": event.component, "done": event.done, "total": event.total }));
    }
}

fn config(plan: &Plan) -> serde_json::Value {
    let mode = match plan.mode {
        Mode::Install => "install",
        Mode::Update => "update",
        Mode::Uninstall => "uninstall",
    };
    let release = plan.payload.as_ref().map(|(_, r)| r);
    json!({
        "mode": mode,
        "toVersion": release.map(|r| r.version.clone()).unwrap_or_default(),
        "fromVersion": plan.installed.as_ref().map(|r| r.version.clone()).unwrap_or_default(),
        "toBuild": release.map(|r| r.build).unwrap_or_default(),
        "fromBuild": plan.installed.as_ref().map(|r| r.build).unwrap_or_default(),
        "sizeBytes": release.map(|r| r.unpacked_size()).unwrap_or_default(),
        "running": os::app_running(plan.root.path()),
    })
}

pub fn run(plan: Plan) {
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let dark = os::prefers_dark();
    let screen = event_loop
        .primary_monitor()
        .map(|m| m.size().to_logical::<f64>(m.scale_factor()));
    let builder = WindowBuilder::new()
        .with_title("Mokun Setup")
        .with_inner_size(window_size(screen))
        .with_resizable(false)
        .with_decorations(false);
    let builder = os::decorate(builder);
    let window = match builder.build(&event_loop) {
        Ok(window) => window,
        Err(error) => return fallback(plan, &format!("window: {error}")),
    };
    os::round_corners(&window);

    let mut context = WebContext::new(Some(std::env::temp_dir().join("mokun-setup-webview")));
    let ipc_proxy = Mutex::new(proxy.clone());
    // The page's ground (ink in dark, apricot in light), painted before it loads.
    let background = if dark {
        (0x1F, 0x14, 0x10, 255)
    } else {
        (0xEB, 0xA0, 0x6A, 255)
    };
    let webview = WebViewBuilder::new_with_web_context(&mut context)
        .with_html(UI)
        .with_initialization_script(format!("window.__MOKUN_SETUP__ = {};", config(&plan)))
        .with_background_color(background)
        .with_devtools(cfg!(debug_assertions))
        .with_ipc_handler(move |request| {
            if let Ok(message) = serde_json::from_str::<UiMessage>(request.body()) {
                if let Ok(proxy) = ipc_proxy.lock() {
                    let _ = proxy.send_event(UserEvent::Ui(message));
                }
            }
        })
        .build(&window);
    let webview = match webview {
        Ok(webview) => webview,
        // No WebView2 runtime: install without the designed window.
        Err(error) => {
            drop(window);
            return fallback(plan, &format!("webview: {error}"));
        }
    };

    let plan = Arc::new(plan);
    let mut busy = false;
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        let _keep_context_alive = &context;
        match event {
            Event::UserEvent(UserEvent::Script(script)) => {
                let _ = webview.evaluate_script(&script);
            }
            Event::UserEvent(UserEvent::JobFinished) => busy = false,
            Event::UserEvent(UserEvent::Ui(message)) => match message {
                UiMessage::Drag => {
                    let _ = window.drag_window();
                }
                UiMessage::Minimize => window.set_minimized(true),
                UiMessage::Close if !busy => *control_flow = ControlFlow::Exit,
                UiMessage::Close => {}
                UiMessage::Launch => {
                    os::launch(&plan.root.stable_exe());
                    *control_flow = ControlFlow::Exit;
                }
                UiMessage::Install { desktop_shortcut } if !busy => {
                    busy = true;
                    spawn_job(&plan, &proxy, move |plan, progress| {
                        jobs::install(plan, &InstallOptions { desktop_shortcut }, progress)
                            .map(|done| json!({ "type": "done", "version": done.version, "running": done.was_running }))
                    });
                }
                UiMessage::Uninstall { remove_data } if !busy => {
                    busy = true;
                    spawn_job(&plan, &proxy, move |plan, progress| {
                        progress.send(json!({ "type": "progress", "phase": "remove", "component": "", "done": 0, "total": 1 }));
                        jobs::uninstall(plan, remove_data).map(|()| json!({ "type": "done" }))
                    });
                }
                UiMessage::Install { .. } | UiMessage::Uninstall { .. } => {}
            },
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } if !busy => *control_flow = ControlFlow::Exit,
            _ => {}
        }
    });
}

fn spawn_job<F>(plan: &Arc<Plan>, proxy: &EventLoopProxy<UserEvent>, job: F)
where
    F: FnOnce(&Plan, &UiProgress) -> Result<serde_json::Value, String> + Send + 'static,
{
    let plan = Arc::clone(plan);
    let progress = UiProgress(Mutex::new(proxy.clone()));
    let finished = proxy.clone();
    thread::spawn(move || {
        let event = job(&plan, &progress)
            .unwrap_or_else(|message| json!({ "type": "error", "message": message }));
        progress.send(event);
        let _ = finished.send_event(UserEvent::JobFinished);
    });
}

/// Without a window: ask once, run the job, report the result in a dialog.
fn fallback(plan: Plan, reason: &str) {
    if !os::confirm_fallback(plan.mode, reason) {
        return;
    }
    let ok = jobs::run_headless(&plan, false);
    os::report_fallback(plan.mode, ok);
    if ok && plan.mode != Mode::Uninstall {
        os::launch(&plan.root.stable_exe());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_design_size_on_a_large_screen() {
        let size = window_size(Some(LogicalSize::new(1920.0, 1080.0)));
        assert_eq!((size.width, size.height), DESIGN_SIZE);
    }

    #[test]
    fn shrinks_with_the_aspect_ratio_on_a_small_screen() {
        // 1920 x 1080 at 200 % scaling.
        let size = window_size(Some(LogicalSize::new(960.0, 540.0)));
        assert!(size.height <= 540.0 * SCREEN_SHARE + 0.01);
        assert!((size.width / size.height - DESIGN_SIZE.0 / DESIGN_SIZE.1).abs() < 1e-9);
    }
}
