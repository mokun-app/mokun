/**
 * Document-level adapters for menu commands that act on whatever the user is
 * editing (Edit menu) or on chat chrome owned by `features/chat` (composer
 * focus, in-thread find). Presentation-only: no runtime state is touched.
 * The app menu restores focus to the previously focused element before these
 * run, so `execCommand` targets the user's text field.
 */

export type EditCommand = "undo" | "redo" | "cut" | "copy" | "paste" | "select-all";

/**
 * A focused element marked `data-edit-routing="events"` serves the clipboard
 * commands from its own `paste` / `copy` / `cut` handlers (the browser pane,
 * whose page is not an editable DOM here): it gets those events instead of
 * `execCommand`, a paste carrying the clipboard text.
 */
function routeToFocusedHandler(command: EditCommand): boolean {
  const target = document.activeElement;
  if (!(target instanceof HTMLElement) || target.dataset.editRouting !== "events") return false;
  if (command !== "paste" && command !== "copy" && command !== "cut") return false;
  if (command !== "paste") {
    target.dispatchEvent(new ClipboardEvent(command, { bubbles: true, cancelable: true }));
    return true;
  }
  void navigator.clipboard
    ?.readText()
    .then((text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      target.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
      );
    })
    .catch(() => {
      // Clipboard permission denied — Ctrl+V in the page still works.
    });
  return true;
}

export function runEditCommand(command: EditCommand): void {
  if (routeToFocusedHandler(command)) return;
  if (command === "paste") {
    // WebView2/WebKitGTK refuse execCommand("paste"); read through the async
    // clipboard API (user-gesture scoped) and insert as typed text instead.
    void navigator.clipboard
      ?.readText()
      .then((text) => {
        if (text) document.execCommand("insertText", false, text);
      })
      .catch(() => {
        // Clipboard permission denied — Ctrl+V in the field still works.
      });
    return;
  }
  document.execCommand(command === "select-all" ? "selectAll" : command);
}

/** The composer's text field and its model chip, by what they are: their labels are translated. */
export const COMPOSER_FIELD = "textarea.cx-composer-input";
const MODEL_CHIP = '[data-popover-trigger="model"][aria-expanded="false"]';

export function focusComposer(doc: Document = document): boolean {
  const field = doc.querySelector<HTMLTextAreaElement>(COMPOSER_FIELD);
  if (!field || field.disabled) return false;
  field.focus();
  return true;
}

/** Opens the composer's model picker; an open one stays. */
export function chooseModel(doc: Document = document): void {
  doc.querySelector<HTMLButtonElement>(MODEL_CHIP)?.click();
}

/** Raised by the `find-in-thread` command; `use-transcript-find` opens the bar on it. */
export const FIND_IN_THREAD_EVENT = "mokun:find-in-thread";

export function openFindInThread(): void {
  document.dispatchEvent(new Event(FIND_IN_THREAD_EVENT));
}

/** Surfaces that own Mod+F themselves: the code editor's search and the terminal. */
const OWNS_FIND = ".cm-editor, .xterm";

/** True when the keystroke's target is a surface with its own Mod+F. */
export function findOwnedByTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(OWNS_FIND) !== null;
}
