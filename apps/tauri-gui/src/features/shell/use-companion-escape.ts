/**
 * Escape for a companion pane (Canvas, browser) — Swift `onExitCommand`:
 * leaves full screen first, then closes / hides the pane (when it can be
 * closed — the design preview cannot). Only while focus
 * rests in the pane (or nowhere): a field, menu, dialog or a key the pane's
 * content already took (`defaultPrevented`, e.g. the remote page) keeps it.
 * A pane with layers of its own (a mode, a panel) offers them first through
 * `claim`: the key closes the innermost layer and the pane stays.
 */

import { useEffect, useRef, type RefObject } from "react";

export interface CompanionEscapeActions {
  expanded: boolean;
  onToggleExpanded?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  /** Closes the pane's innermost layer; true when it did (the key is spent). */
  claim?: (() => boolean) | undefined;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function useCompanionEscape(
  paneRef: RefObject<HTMLElement | null>,
  actions: CompanionEscapeActions
): void {
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const target = event.target;
      const inPane = target instanceof Node && paneRef.current?.contains(target) === true;
      if (!inPane && target !== document.body) return;
      if (isEditableTarget(target)) return;
      const current = latest.current;
      const claimed = current.claim?.() === true;
      const leave =
        current.expanded && current.onToggleExpanded ? current.onToggleExpanded : current.onClose;
      if (!claimed && !leave) return;
      event.preventDefault();
      if (!claimed) leave?.();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [paneRef]);
}
