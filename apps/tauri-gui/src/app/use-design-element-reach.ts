/**
 * Whether the picked element can be changed by hand at all (Swift `DesignElementReach.swift`). The page
 * agent sees what a script built like any other element, but the runtime writes into the page's source,
 * so it is asked at selection time: a preview (which writes nothing) of the element's own layout is
 * refused when its selector names nothing there.
 */

import { useEffect, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { DesignEditTargetView } from "../domain/design-edit.js";
import { isRecord } from "../domain/is-record.js";

/** The runtime's refusals that mean "not in the page's source". */
const REFUSALS: ReadonlySet<unknown> = new Set(["edit_target_missing", "edit_not_styleable"]);

export function useDesignElementReach(
  chatStore: ChatStore,
  page: { sessionId: string; ref: string } | null,
  selection: { target: DesignEditTargetView } | null
): boolean {
  const target = selection?.target;
  const sessionId = page?.sessionId;
  const ref = page?.ref;
  const selector = target?.anchor.selector;
  const display = target?.style["display"] || "block";
  const key = sessionId && ref && selector ? `${sessionId}/${ref}/${selector}` : null;
  const [unreachable, setUnreachable] = useState<string | null>(null);
  useEffect(() => {
    setUnreachable(null);
    if (!key || !sessionId || !ref || !selector) return;
    let current = true;
    void chatStore
      .executeRaw(
        "editDesignPage",
        { ref, edit: { kind: "style", selector, props: { display } }, preview: true },
        { sessionId }
      )
      .then((outcome) => {
        const result = outcome.kind === "ok" ? outcome.result : null;
        // Any other failure says nothing about the element: a write reports itself.
        if (current && isRecord(result) && REFUSALS.has(result.code)) setUnreachable(key);
      });
    return () => {
      current = false;
    };
  }, [chatStore, key, sessionId, ref, selector, display]);
  return key !== null && unreachable === key;
}
