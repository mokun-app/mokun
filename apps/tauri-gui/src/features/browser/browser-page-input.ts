/**
 * The page area's DOM handlers: pointer, wheel, key and composition events
 * mapped to page CSS pixels and runtime inputs (`domain/browser-pane.ts`), and
 * the clipboard events whose text `browser-clipboard.ts` carries. A press goes
 * out as `down` / drag moves / `up` with the real button and modifiers; the
 * pointer is captured so the `up` always arrives, even over the chrome. Keys
 * go to the page except the pane's own browser shortcuts and the window-wide
 * app hotkeys, which are left alone. Every handler is inert while no frame
 * shows.
 */

import type { DOMAttributes, RefObject } from "react";
import { isAppHotkey } from "../../application/app-menu-model.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import {
  clampedViewportPoint,
  toViewportPoint,
  wheelDelta,
  type BrowserFrameView,
  type BrowserPaneUserInput,
  type FittedImage
} from "../../domain/browser-pane.js";
import {
  browserKeyInput,
  browserShortcut,
  type BrowserShortcut
} from "../../domain/browser-pane-keys.js";
import {
  nextClickCount,
  pointerButton,
  pointerModifiers,
  type ClickMemory
} from "../../domain/browser-pane-pointer.js";
import { pastedText } from "./browser-clipboard.js";

export interface PageInputGeometry {
  pageRef: RefObject<HTMLDivElement | null>;
  fitted: FittedImage;
  viewport: { width: number; height: number };
}

/** What the handlers remember between events (one object per page area). */
export interface PageInputState {
  lastPress: ClickMemory | null;
  /** A `down` went out and its `up` has not. */
  pressed: boolean;
}

export const newPageInputState = (): PageInputState => ({ lastPress: null, pressed: false });

export interface PageInputOptions {
  state: PageInputState;
  platform: DesktopPlatform;
  onShortcut: (shortcut: BrowserShortcut) => void;
  /** Escape cancels a pick in progress; true = taken, the page does not see it. */
  onEscape?: () => boolean;
  now?: () => number;
}

type PageHandlers = Pick<
  DOMAttributes<HTMLDivElement>,
  | "onPointerDown"
  | "onPointerMove"
  | "onPointerUp"
  | "onPointerCancel"
  | "onWheel"
  | "onKeyDown"
  | "onCompositionUpdate"
  | "onCompositionEnd"
  | "onInput"
  | "onPaste"
  | "onCopy"
  | "onCut"
>;

export function pageInputHandlers(
  frame: BrowserFrameView | null,
  { pageRef, fitted, viewport }: PageInputGeometry,
  onInput: (event: BrowserPaneUserInput) => void,
  { state, platform, onShortcut, onEscape, now = Date.now }: PageInputOptions
): PageHandlers {
  const pointFor = (
    clientX: number,
    clientY: number,
    clamp: boolean
  ): { x: number; y: number } | null => {
    const rect = pageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const map = clamp ? clampedViewportPoint : toViewportPoint;
    return map(clientX - rect.left, clientY - rect.top, fitted, viewport);
  };
  const release = (event: Parameters<NonNullable<PageHandlers["onPointerUp"]>>[0]): void => {
    if (!state.pressed) return;
    state.pressed = false;
    const point = pointFor(event.clientX, event.clientY, true);
    if (point) {
      onInput({
        kind: "up",
        ...point,
        button: pointerButton(event.button),
        clickCount: state.lastPress?.count ?? 1,
        ...modifiersOf(event)
      });
    }
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // The capture already ended with the pointer.
    }
  };
  return {
    onPointerDown: (event) => {
      event.currentTarget.focus();
      if (!frame || state.pressed) return;
      const point = pointFor(event.clientX, event.clientY, false);
      if (!point) return;
      event.preventDefault();
      const button = pointerButton(event.button);
      state.lastPress = nextClickCount(state.lastPress, { at: now(), ...point, button });
      state.pressed = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      onInput({
        kind: "down",
        ...point,
        button,
        clickCount: state.lastPress.count,
        ...modifiersOf(event)
      });
    },
    // Every move goes to the input pump: one request in flight, the rest
    // collapse into the latest point, so the gesture's end always arrives.
    onPointerMove: (event) => {
      if (!frame) return;
      const point = pointFor(event.clientX, event.clientY, state.pressed);
      if (point) onInput({ kind: "move", ...point });
    },
    onPointerUp: release,
    onPointerCancel: release,
    onWheel: (event) => {
      if (!frame) return;
      const point = pointFor(event.clientX, event.clientY, false);
      if (!point) return;
      const scale = fitted.width > 0 ? viewport.width / fitted.width : 1;
      onInput({
        kind: "wheel",
        ...point,
        ...wheelDelta(event.deltaX, event.deltaY, event.deltaMode, scale, viewport.height)
      });
    },
    onKeyDown: (event) => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape" && !event.shiftKey && onEscape?.()) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const shortcut = browserShortcut(event);
      if (shortcut) {
        event.preventDefault();
        event.stopPropagation();
        onShortcut(shortcut);
        return;
      }
      if (!frame || isAppHotkey(event.nativeEvent, platform)) return;
      const input = browserKeyInput(event);
      if (!input) return;
      event.preventDefault();
      onInput(input);
    },
    // Composed text (IME, dead keys) never arrives as key events.
    onCompositionUpdate: (event) => {
      if (frame) onInput({ kind: "composition", text: event.data });
    },
    onCompositionEnd: (event) => {
      if (frame) onInput({ kind: "compositionEnd", text: event.data });
    },
    // The hidden field only carries focus and composition; whatever it took is not kept.
    onInput: (event) => {
      if (!event.nativeEvent.isComposing && event.target instanceof HTMLInputElement) {
        event.target.value = "";
      }
    },
    // The webview's own paste event carries the system clipboard's text.
    onPaste: (event) => {
      event.preventDefault();
      const text = pastedText(event.clipboardData);
      if (frame && text) onInput({ kind: "paste", text });
    },
    onCopy: (event) => {
      event.preventDefault();
      if (frame) onInput({ kind: "copy" });
    },
    onCut: (event) => {
      event.preventDefault();
      if (frame) onInput({ kind: "cut" });
    }
  };
}

function modifiersOf(event: Parameters<typeof pointerModifiers>[0]): {
  modifiers?: NonNullable<ReturnType<typeof pointerModifiers>>;
} {
  const modifiers = pointerModifiers(event);
  return modifiers ? { modifiers } : {};
}
