/**
 * The window while first-run onboarding is open: fixed at the design size
 * (shrunk on a small screen, content zoomed to match), centred, neither
 * resizable, maximizable nor full screen — and the way back to how it was.
 * Inert outside the Tauri webview; every step fails closed.
 */

import {
  onboardingWindowFit,
  type LogicalExtent
} from "../../features/onboarding/onboarding-window-size.js";
import { isTauriRuntime } from "./tauri-transport.js";

/** `minWidth` / `minHeight` of the window in `tauri.conf.json`. */
const APP_MIN_SIZE: LogicalExtent = { width: 640, height: 600 };

/** Fixes the onboarding window; resolves to the function that gives it back. */
export async function enterOnboardingWindow(): Promise<() => Promise<void>> {
  if (!isTauriRuntime()) return async () => undefined;
  const { getCurrentWindow, currentMonitor, LogicalSize, LogicalPosition } =
    await import("@tauri-apps/api/window");
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  const win = getCurrentWindow();
  const webview = getCurrentWebview();

  const scaleFactor = await win.scaleFactor();
  const before = {
    size: (await win.innerSize()).toLogical(scaleFactor),
    position: (await win.outerPosition()).toLogical(scaleFactor),
    maximized: await win.isMaximized(),
    fullscreen: await win.isFullscreen()
  };
  const monitor = await currentMonitor();
  const fit = onboardingWindowFit(
    monitor
      ? {
          width: monitor.size.width / monitor.scaleFactor,
          height: monitor.size.height / monitor.scaleFactor
        }
      : null
  );

  if (before.fullscreen) await win.setFullscreen(false);
  if (before.maximized) await win.unmaximize();
  const target = new LogicalSize(fit.size.width, fit.size.height);
  await win.setMinSize(target);
  await win.setMaxSize(target);
  await win.setResizable(false);
  await win.setMaximizable(false);
  await win.setSize(target);
  await win.center();
  if (fit.scale !== 1) await webview.setZoom(fit.scale);

  return async () => {
    try {
      if (fit.scale !== 1) await webview.setZoom(1);
      await win.setMaxSize(null);
      await win.setMinSize(new LogicalSize(APP_MIN_SIZE.width, APP_MIN_SIZE.height));
      await win.setResizable(true);
      await win.setMaximizable(true);
      await win.setSize(new LogicalSize(before.size.width, before.size.height));
      await win.setPosition(new LogicalPosition(before.position.x, before.position.y));
      if (before.maximized) await win.maximize();
      if (before.fullscreen) await win.setFullscreen(true);
    } catch {
      // Fail closed: the window stays usable at the size onboarding left.
    }
  };
}
