/**
 * The page view's editing session: a page that declares tokens or tweaks is tuned in the panel
 * (`DesignEdit.startTweaks`), so showing the page view starts Fine-tune and leaving it flushes and ends it.
 * An earlier version or a draft on screen (`blocked`) and an element edit hold it back.
 */

import { useEffect, useRef } from "react";
import type { DesignEdit } from "./use-design-edit.js";

export function useDesignStyleSession(input: {
  edits: Pick<DesignEdit, "mode" | "hasTokens" | "startTweaks" | "end">;
  /** The panel shows the page view. */
  active: boolean;
  blocked: boolean;
}): void {
  const { edits, active, blocked } = input;
  const started = useRef(false);
  useEffect(() => {
    if (active && !blocked && edits.hasTokens === true && edits.mode === "off") {
      started.current = true;
      edits.startTweaks();
    } else if (!active && started.current) {
      started.current = false;
      if (edits.mode === "tweaking") void edits.end();
    }
    // `edits` changes every render; what it says decides.
  }, [active, blocked, edits.hasTokens, edits.mode]);
}
