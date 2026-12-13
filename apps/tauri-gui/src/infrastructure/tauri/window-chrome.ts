/**
 * Native window chrome for the frameless Tauri window. The SPA draws the
 * titlebar (drag regions via `data-tauri-drag-region`) and the window
 * controls, matching the Swift client's chromeless look. All controls are
 * inert outside the Tauri webview (browser previews/tests) — the label set
 * and drag-region contract stay testable without a webview.
 */

import { isTauriRuntime } from "./tauri-transport.js";

export interface WindowControls {
  minimize: () => void;
  toggleMaximize: () => void;
  close: () => void;
}

/**
 * True when the window-controls cluster should render. Drag regions are
 * harmless in browsers (attribute with no handler), so only the buttons are
 * gated.
 */
export function showsWindowControls(): boolean {
  return isTauriRuntime();
}

export function windowControls(): WindowControls | null {
  if (!showsWindowControls()) return null;
  return {
    minimize: () => {
      void (async () => {
        try {
          const { getCurrentWindow } = await import("@tauri-apps/api/window");
          await getCurrentWindow().minimize();
        } catch {
          // Controls fail closed; decorations are off, so nothing else to do.
        }
      })();
    },
    toggleMaximize: () => {
      void (async () => {
        try {
          const { getCurrentWindow } = await import("@tauri-apps/api/window");
          await getCurrentWindow().toggleMaximize();
        } catch {
          // Fail closed, as above.
        }
      })();
    },
    close: () => {
      void (async () => {
        try {
          const { getCurrentWindow } = await import("@tauri-apps/api/window");
          await getCurrentWindow().close();
        } catch {
          // Fail closed, as above.
        }
      })();
    }
  };
}

/**
 * The window's full screen (Design Present); null outside the webview.
 * Fails closed like the caption buttons.
 */
export function windowFullscreen(): ((on: boolean) => void) | null {
  if (!showsWindowControls()) return null;
  return (on) => {
    void (async () => {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        await getCurrentWindow().setFullscreen(on);
      } catch {
        // Fail closed: the preview still fills the window.
      }
    })();
  };
}

/**
 * Maximized-state feed for the caption buttons (Windows restore glyph).
 * Inert outside the webview; failures leave the last known state.
 */
export function subscribeMaximized(onChange: (maximized: boolean) => void): () => void {
  if (!showsWindowControls()) return () => {};
  let disposed = false;
  let unlisten: (() => void) | null = null;
  void (async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const current = getCurrentWindow();
      const report = async (): Promise<void> => {
        const maximized = await current.isMaximized();
        if (!disposed) onChange(maximized);
      };
      await report();
      const stop = await current.onResized(() => {
        void report().catch(() => {});
      });
      if (disposed) stop();
      else unlisten = stop;
    } catch {
      // No window API (tests/previews) — keep the restored glyph.
    }
  })();
  return () => {
    disposed = true;
    unlisten?.();
  };
}

/** Drag-region attribute for titlebar chrome (native drag handled by Tauri). */
export const DRAG_REGION_ATTRIBUTE = "data-tauri-drag-region";

/** Tints the window's backdrop for the app's own light / dark mode (no-op without one). */
export async function setWindowGroundTheme(dark: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("set_window_ground_theme", { dark });
}

/**
 * The Windows system menu of the frameless window (Restore / Move / Size /
 * Minimize / Maximize / Close), at the cursor or, from the keyboard, at the
 * window's top-left. Fails closed; no-op outside the webview.
 */
export async function showWindowSystemMenu(atCursor: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("show_window_system_menu", { atCursor });
  } catch {
    // Fail closed: the caption buttons still work.
  }
}
