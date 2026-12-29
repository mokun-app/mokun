/**
 * Direct manipulation on the Design preview: with an element selected (the Design view's sticky selection),
 * the page agent lets the user drag it among its siblings, pull the handles of
 * its spacing and size, or align several (`setDirectEdit`), and answers each
 * gesture with ONE `directEdit` message on release. The host writes it as it
 * is (`editDesignPage`, a change of its own, so one undo takes back one
 * gesture), shows the saved rules (`setPreviewStyles` — that also drops the
 * agent's own gesture preview) until the page's listing has caught up with the
 * write, keeps the moved element selected under its new selector, and on a
 * refusal loads the page again (what the user did is not on it) and says why.
 */

import { useCallback, useRef, useState } from "react";
import type { DirectEdit, SlideEdit } from "@mokun/runtime/design-preview-agent";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { designTargetKey, useActionTarget, useTargetLine } from "./design-action-target.js";
import type { DesignMomentClock } from "./design-moment-clock.js";
import type { DesignEditAnswer } from "./design-edit-requests.js";
import type { ImageWrite } from "./design-image-edit.js";

/** What the agent reports when a gesture ends (`DesignPreviewAgentMessage` `directEdit`). */
export interface DirectEditMessage {
  /** A gesture, or a write of the picked image (its file, its alt text): written the same way, one change each. */
  edit: DirectEdit | SlideEdit | ImageWrite;
  /** A reorder: the selectors the moved element has now. */
  selection?: string[] | undefined;
}

export interface DesignDirectEdit {
  /** The gestures are on (`setDirectEdit`): an element is selected and none is being typed into. */
  enabled: boolean;
  /** The saved rules of the last gesture while the listing lags the write; null: none to show. */
  css: string | null;
  onDirectEdit: (message: DirectEditMessage) => void;
  /** Shows a failure of a step before the write (an image that could not be stored) where a write's failure shows. */
  report: (reason: string) => void;
  error: string | null;
  dismissError: () => void;
}

/** A reorder names the moved element only when the page moved it itself. */
function pageDrew(message: DirectEditMessage): boolean {
  return message.edit.kind !== "reorder" || message.selection !== undefined;
}

export function useDesignDirectEdit(input: {
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  /** An element is selected (the card is open on it). */
  selected: boolean;
  /** The page is typing into the selected element: its gestures wait until the typing ends. */
  typing: boolean;
  /** The verbs on the page wait (an earlier version or a draft is on screen). */
  blocked: boolean;
  write: (edit: DirectEdit | SlideEdit | ImageWrite, seen?: boolean) => Promise<DesignEditAnswer>;
  /** The moved element's new selector. */
  reselect: (selector: string) => void;
  /** Load the page again. */
  reload: () => void;
  /** A linked file has no listed time to see its write land: load it after a write too. */
  reloadAfterWrite: boolean;
  /** Times a gesture from its end until the preview shows the written page (`edit_painted`); absent: not timed. */
  moments?: DesignMomentClock | undefined;
}): DesignDirectEdit {
  const { page, write, reselect, reload, moments } = input;
  const sessionId = page?.sessionId;
  const ref = page?.ref;
  const key = designTargetKey({ sessionId: page?.sessionId, ref: page?.ref });
  const begin = useActionTarget(key);
  const line = useTargetLine(key);
  const setError = line.set;
  const [landed, setLanded] = useState<{ key: string; css: string; at: number } | null>(null);
  // Gestures are written one after the other: each names the state the one before left.
  const writes = useRef<Promise<unknown>>(Promise.resolve());

  const onDirectEdit = useCallback(
    (message: DirectEditMessage): void => {
      const guard = begin();
      setError(null, guard);
      const timing =
        sessionId && ref
          ? moments?.begin("edit_painted", {
              sessionId,
              scope: `${sessionId}/${ref}`,
              variant: message.edit.kind
            })
          : undefined;
      const written = writes.current.then(() => write(message.edit, pageDrew(message)));
      writes.current = written.catch(() => undefined);
      void written
        .then((answer) => {
          if (!guard.current()) {
            timing?.drop();
            return;
          }
          if ("error" in answer) {
            timing?.failed();
            setError(answer.error, guard);
            reload();
            return;
          }
          if (answer.css !== null && answer.modifiedAtMs !== undefined) {
            setLanded({ key: guard.key, css: answer.css, at: answer.modifiedAtMs });
          }
          const [moved] = message.selection ?? [];
          if (moved) reselect(moved);
          if (input.reloadAfterWrite) reload();
        })
        .catch((cause: unknown) => {
          if (!guard.current()) {
            timing?.drop();
            return;
          }
          timing?.failed();
          setError(unknownErrorMessage(cause), guard);
          reload();
        });
    },
    [begin, setError, write, reselect, reload, input.reloadAfterWrite, moments, sessionId, ref]
  );

  // The rules show only until the listing reports the write: the page it loads has them itself.
  const listed = page?.modifiedAt;
  const css =
    landed && landed.key === key && listed !== undefined && listed < landed.at ? landed.css : null;
  return {
    enabled: page !== null && input.selected && !input.typing && !input.blocked,
    css,
    onDirectEdit,
    report: (reason) => setError(reason, begin()),
    error: line.text,
    dismissError: () => setError(null)
  };
}
