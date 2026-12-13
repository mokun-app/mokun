/**
 * Focus containment for modal dialogs: Tab wraps inside the container and
 * focus returns to the previously focused element on teardown. Visibility
 * is judged by attributes, not layout — jsdom computes no layout, and a
 * `getClientRects`/`offsetParent` filter would make the behavior untestable
 * and silently empty in real hidden cases we already mark semantically.
 */

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])'
].join(",");

function isFocusable(element: HTMLElement): boolean {
  if (element.hasAttribute("disabled")) return false;
  if (element.getAttribute("aria-hidden") === "true") return false;
  if (element.hidden) return false;
  return true;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isFocusable
  );
}

export interface FocusTrap {
  activate(): void;
  deactivate(): void;
}

export interface FocusTrapOptions {
  /** Element focused on activate; defaults to the container itself. */
  initialFocus?: HTMLElement | null;
  /** Focus the element that had it before `activate()` on teardown (default true). */
  restoreFocus?: boolean;
}

export function createFocusTrap(container: HTMLElement, options: FocusTrapOptions = {}): FocusTrap {
  const previouslyFocused =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Tab") return;
    const focusable = getFocusableElements(container);
    if (focusable.length === 0) {
      event.preventDefault();
      container.focus();
      return;
    }
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    const inside = active instanceof HTMLElement && container.contains(active);
    if (event.shiftKey) {
      if (!inside || active === first) {
        event.preventDefault();
        last.focus();
      }
      return;
    }
    if (!inside || active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return {
    activate() {
      document.addEventListener("keydown", onKeyDown, true);
      (options.initialFocus ?? container).focus();
    },
    deactivate() {
      document.removeEventListener("keydown", onKeyDown, true);
      if (options.restoreFocus !== false) previouslyFocused?.focus();
    }
  };
}
