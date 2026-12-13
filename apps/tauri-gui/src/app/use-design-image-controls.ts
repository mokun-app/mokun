/**
 * What the picked image's controls do (the bar's grips and the panel's Image section, one set): replace
 * its file with a picture the user chose, and write its alt text. Both are changes of the page of their
 * own (`editDesignPage` kinds `image` and `attribute`), written the way the page agent's gestures are
 * (`use-design-direct-edit.ts`: one after the other, the page loads again, a refusal shows in the
 * bar's error place). The fit is a style edit and goes through the edit session like any other.
 */

import { useCallback, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { attachImageFile, imageFileRefusal } from "./design-image-edit.js";
import type { DesignDirectEdit } from "./use-design-direct-edit.js";
import type { DesignEdit } from "./use-design-edit.js";

export interface DesignImageControls {
  /** The picked image gets this picture (stored, then written into the page). */
  replace: (file: File) => void;
  /** The picked image's alt text; an empty text marks it decorative. */
  setAlt: (text: string) => void;
  /** A picture is being stored: Replace waits. */
  busy: boolean;
}

export function useDesignImageControls(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string } | null;
  direct: Pick<DesignDirectEdit, "onDirectEdit" | "report">;
  edits: Pick<DesignEdit, "target" | "patchImage">;
}): DesignImageControls {
  const { chatStore, page, direct, edits } = input;
  const [busy, setBusy] = useState(false);
  const storing = useRef(false);
  const selector = edits.target?.image?.selector;

  const replace = useCallback(
    (file: File): void => {
      if (!page || selector === undefined || storing.current) return;
      const refusal = imageFileRefusal(file);
      if (refusal) {
        direct.report(refusal);
        return;
      }
      storing.current = true;
      setBusy(true);
      void attachImageFile(chatStore, page.sessionId, file)
        .then((stored) => {
          if (stored.ok) {
            direct.onDirectEdit({
              edit: { kind: "image", selector, attachmentId: stored.id }
            });
          } else direct.report(stored.reason);
        })
        .finally(() => {
          storing.current = false;
          setBusy(false);
        });
    },
    [chatStore, page, selector, direct]
  );

  const setAlt = useCallback(
    (text: string): void => {
      if (selector === undefined) return;
      direct.onDirectEdit({ edit: { kind: "attribute", selector, name: "alt", value: text } });
      edits.patchImage({ alt: text });
    },
    [selector, direct, edits]
  );

  return { replace, setAlt, busy };
}
