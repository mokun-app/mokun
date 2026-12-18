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

/** Logical size and position of the window, and its state. */
export interface WindowPlacement {
  width: number;
  height: number;
  x: number;
  y: number;
  maximized: boolean;
  fullscreen: boolean;
}

/** Keeps the placement to return to beyond a quit (the onboarding store). */
export interface ReturnPlacementStore {
  /** Records `current` unless an earlier placement is still owed, and returns the one to go back to. */
  remember: (current: WindowPlacement) => WindowPlacement;
  read: () => WindowPlacement | null;
  forget: () => void;
}

type WindowApi = typeof import("@tauri-apps/api/window");
type AppWindow = ReturnType<WindowApi["getCurrentWindow"]>;

/** Fixes the onboarding window; resolves to the function that gives it back. */
export async function enterOnboardingWindow(
  store: ReturnPlacementStore
): Promise<() => Promise<void>> {
  if (!isTauriRuntime()) return async () => undefined;
  const api = await import("@tauri-apps/api/window");
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  const win = api.getCurrentWindow();
  const webview = getCurrentWebview();

  const scaleFactor = await win.scaleFactor();
  const size = (await win.innerSize()).toLogical(scaleFactor);
  const position = (await win.outerPosition()).toLogical(scaleFactor);
  const current: WindowPlacement = {
    width: size.width,
    height: size.height,
    x: position.x,
    y: position.y,
    maximized: await win.isMaximized(),
    fullscreen: await win.isFullscreen()
  };
  const returnTo = store.remember(current);
  const monitor = await api.currentMonitor();
  const fit = onboardingWindowFit(
    monitor
      ? {
          width: monitor.size.width / monitor.scaleFactor,
          height: monitor.size.height / monitor.scaleFactor
        }
      : null
  );

  if (current.fullscreen) await win.setFullscreen(false);
  if (current.maximized) await win.unmaximize();
  const target = new api.LogicalSize(fit.size.width, fit.size.height);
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
      await giveBack(api, win, returnTo);
      store.forget();
    } catch {
      // Fail closed: the window stays usable at the size onboarding left.
    }
  };
}

/**
 * At launch without onboarding: a window an earlier onboarding still owes back (the app quit
 * while it was open, after it was marked done) gets its size, position and state back.
 */
export async function restorePendingOnboardingWindow(store: ReturnPlacementStore): Promise<void> {
  const returnTo = store.read();
  if (!returnTo || !isTauriRuntime()) return;
  try {
    const api = await import("@tauri-apps/api/window");
    await giveBack(api, api.getCurrentWindow(), returnTo);
    store.forget();
  } catch {
    // Fail closed: the window keeps the size it opened with; the record is tried again next launch.
  }
}

async function giveBack(api: WindowApi, win: AppWindow, to: WindowPlacement): Promise<void> {
  await win.setMaxSize(null);
  await win.setMinSize(new api.LogicalSize(APP_MIN_SIZE.width, APP_MIN_SIZE.height));
  await win.setResizable(true);
  await win.setMaximizable(true);
  await win.setSize(new api.LogicalSize(to.width, to.height));
  await win.setPosition(new api.LogicalPosition(to.x, to.y));
  if (to.maximized) await win.maximize();
  if (to.fullscreen) await win.setFullscreen(true);
}
