/**
 * One owner for "this surface closes": Escape, an outside press, window
 * blur / resize / scroll, focus containment and focus return. Menus,
 * popovers, dialogs and palettes all build on it, so a surface never
 * hand-rolls a keydown or pointerdown listener.
 *
 * Escape is routed through one stack: only the most recently activated
 * surface that owns the event (see `escapeWithin`) closes, so Escape in a
 * menu opened from a dialog closes the menu first. A handler that already
 * consumed the key (`defaultPrevented`, e.g. an editor's own Escape) wins.
 */

import { useEffect, useRef, type RefObject } from "react";
import { createFocusTrap } from "./focus-manager.js";

export type DismissViewportEvent = "blur" | "resize" | "scroll";

export interface DismissableOptions {
  /** False while the surface is closed (default true). */
  active?: boolean;
  /** Escape. Return nothing; the hook prevents the key's default. */
  onEscape?: (() => void) | undefined;
  /** A pointerdown outside the surface (and outside `ignore`), or a `dismissOn` event. */
  onOutside?: (() => void) | undefined;
  /** The trigger: presses on it are the trigger's to handle, not "outside". */
  ignore?: RefObject<HTMLElement | null> | undefined;
  /** Window events that also count as "outside". */
  dismissOn?: readonly DismissViewportEvent[];
  /** Only an Escape whose target is inside the surface counts (panes sharing a page). */
  escapeWithin?: boolean;
  /** Tab wraps inside the surface; the surface (or `initialFocus`) takes focus. */
  trapFocus?: boolean;
  initialFocus?: ((surface: HTMLElement) => HTMLElement | null) | undefined;
  /** On close, focus goes back to what had it on open (unless the user moved on). */
  returnFocus?: boolean;
}

interface EscapeEntry {
  surface: RefObject<HTMLElement | null> | null;
  within: boolean;
  handle: () => void;
}

const escapeStack: EscapeEntry[] = [];

function onEscapeKey(event: KeyboardEvent): void {
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
  const target = event.target instanceof Node ? event.target : null;
  for (let index = escapeStack.length - 1; index >= 0; index -= 1) {
    const entry = escapeStack[index];
    if (!entry) continue;
    if (entry.within && !(target && entry.surface?.current?.contains(target))) continue;
    event.preventDefault();
    event.stopPropagation();
    entry.handle();
    return;
  }
}

function pushEscape(entry: EscapeEntry): () => void {
  if (escapeStack.length === 0) document.addEventListener("keydown", onEscapeKey);
  escapeStack.push(entry);
  return () => {
    escapeStack.splice(escapeStack.indexOf(entry), 1);
    if (escapeStack.length === 0) document.removeEventListener("keydown", onEscapeKey);
  };
}

/** Focus is still the surface's (or nobody's): the user did not move on by hand. */
function focusIsFree(surface: HTMLElement | null): boolean {
  const active = document.activeElement;
  return !active || active === document.body || (surface?.contains(active) ?? true);
}

/** `ref` is null for a surface with no element of its own: only Escape applies. */
export function useDismissable(
  ref: RefObject<HTMLElement | null> | null,
  options: DismissableOptions
): void {
  const latest = useRef(options);
  latest.current = options;
  const active = options.active ?? true;
  const trapFocus = options.trapFocus === true;
  const wantsEscape = options.onEscape !== undefined;
  const wantsOutside = options.onOutside !== undefined;
  const dismissOnKey = (options.dismissOn ?? []).join(",");

  useEffect(() => {
    if (!active || !wantsEscape) return;
    return pushEscape({
      surface: ref,
      within: latest.current.escapeWithin === true,
      handle: () => latest.current.onEscape?.()
    });
  }, [active, wantsEscape, ref]);

  useEffect(() => {
    if (!active || !wantsOutside) return;
    const onPointer = (event: PointerEvent): void => {
      const target = event.target instanceof Node ? event.target : null;
      if (target && ref?.current?.contains(target)) return;
      if (target && latest.current.ignore?.current?.contains(target)) return;
      latest.current.onOutside?.();
    };
    const away = (): void => latest.current.onOutside?.();
    document.addEventListener("pointerdown", onPointer, true);
    const events = dismissOnKey === "" ? [] : (dismissOnKey.split(",") as DismissViewportEvent[]);
    for (const name of events) {
      if (name === "scroll") window.addEventListener("scroll", away, true);
      else window.addEventListener(name, away);
    }
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      for (const name of events) {
        if (name === "scroll") window.removeEventListener("scroll", away, true);
        else window.removeEventListener(name, away);
      }
    };
  }, [active, wantsOutside, dismissOnKey, ref]);

  useEffect(() => {
    const surface = ref?.current;
    if (!active || !surface || (!trapFocus && latest.current.returnFocus !== true)) return;
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!trapFocus) {
      return () => {
        if (focusIsFree(surface) && back?.isConnected) back.focus({ preventScroll: true });
      };
    }
    const trap = createFocusTrap(surface, {
      initialFocus: latest.current.initialFocus?.(surface) ?? null,
      restoreFocus: false
    });
    trap.activate();
    return () => {
      trap.deactivate();
      if (latest.current.returnFocus !== false && back?.isConnected) {
        back.focus({ preventScroll: true });
      }
    };
  }, [active, trapFocus, ref]);
}
