/**
 * Keyboard focus follows a new place to type: a new chat, a switched project, a dialog that
 * started a chat. The composer is not always mounted or enabled the moment the state changes, and a
 * closing dialog hands focus back to its trigger after that, so the request keeps asking for a
 * while — until the user does something of their own (key, pointer) or the time is up. Focus
 * already in another text field, or inside an open dialog, is left alone.
 */

import { focusComposer } from "./document-commands.js";

/** Frames the request keeps trying (about three seconds): a runtime switch and a dialog's close fit in. @provenance cap */
export const COMPOSER_FOCUS_FRAMES = 180;

const COMPOSER_FIELD = 'textarea[aria-label="Message"]';
const OPEN_DIALOG = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]';

export interface ComposerFocusHost {
  doc: Document;
  requestFrame: (run: () => void) => number;
  cancelFrame: (handle: number) => void;
}

const browserHost = (): ComposerFocusHost => ({
  doc: document,
  requestFrame: (run) => requestAnimationFrame(run),
  cancelFrame: (handle) => cancelAnimationFrame(handle)
});

/** A text field other than the composer: the user is typing there. */
function isOtherTextField(active: Element | null): boolean {
  if (!(active instanceof HTMLElement)) return false;
  if (active.matches(COMPOSER_FIELD)) return false;
  return (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    active.isContentEditable
  );
}

let cancelPending: (() => void) | null = null;

/** Moves focus to the composer once it can take it; returns a cancel for tests and callers. */
export function requestComposerFocus(host: ComposerFocusHost = browserHost()): () => void {
  cancelPending?.();
  let frames = 0;
  let handle = 0;
  const stop = (): void => {
    host.cancelFrame(handle);
    host.doc.removeEventListener("keydown", stop, true);
    host.doc.removeEventListener("pointerdown", stop, true);
    if (cancelPending === stop) cancelPending = null;
  };
  const tick = (): void => {
    const active = host.doc.activeElement;
    const blocked = isOtherTextField(active) || (active?.closest(OPEN_DIALOG) ?? null) !== null;
    if (!blocked && !active?.matches(COMPOSER_FIELD)) focusComposer(host.doc);
    frames += 1;
    if (frames >= COMPOSER_FOCUS_FRAMES) stop();
    else handle = host.requestFrame(tick);
  };
  host.doc.addEventListener("keydown", stop, true);
  host.doc.addEventListener("pointerdown", stop, true);
  cancelPending = stop;
  handle = host.requestFrame(tick);
  return stop;
}
