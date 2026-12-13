/**
 * The composer card takes a Folder-tab row: the row becomes a `#` file
 * reference at the caret (`domain/folder-reference.ts`), not an attachment.
 * The tree reports the row it holds over the card and its release
 * (`application/folder-reference-drag.ts`); OS file drops keep going to the
 * chat column's attach handler (`use-chat-file-drop.ts`).
 */

import type { RefObject } from "react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  FOLDER_REFERENCE_TARGET,
  onFolderReferenceDrag
} from "../../application/folder-reference-drag.js";
import { insertFileReference } from "../../domain/folder-reference.js";

export interface ComposerReferenceDrop {
  /** A Folder-tab row hovers over the composer. */
  active: boolean;
  /** Marks the card as a taker while it can take a row. */
  dropProps: Record<string, string>;
}

export function useComposerReferenceDrop(
  enabled: boolean,
  draft: string,
  setDraft: (value: string) => void,
  inputRef: RefObject<HTMLTextAreaElement | null>
): ComposerReferenceDrop {
  const id = useId();
  const [active, setActive] = useState(false);
  const pendingCaret = useRef<number | null>(null);
  const latest = useRef({ draft, setDraft });
  latest.current = { draft, setDraft };

  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    const el = inputRef.current;
    if (caret === null || !el) return;
    pendingCaret.current = null;
    el.focus();
    el.setSelectionRange(caret, caret);
  }, [draft, inputRef]);

  useEffect(() => {
    if (!enabled) return setActive(false);
    return onFolderReferenceDrag((drag) => {
      if (drag.kind === "over") return setActive(drag.target === id);
      if (drag.target !== id) return;
      setActive(false);
      const el = inputRef.current;
      const text = latest.current.draft;
      const caret = el?.selectionStart ?? text.length;
      const applied = insertFileReference(
        text,
        { start: caret, end: el?.selectionEnd ?? caret },
        drag.path
      );
      pendingCaret.current = applied.caret;
      latest.current.setDraft(applied.text);
    });
  }, [enabled, id, inputRef]);

  return { active, dropProps: enabled ? { [FOLDER_REFERENCE_TARGET]: id } : {} };
}
