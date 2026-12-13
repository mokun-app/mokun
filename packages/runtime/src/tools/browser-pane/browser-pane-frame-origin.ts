/**
 * Which frame an event of the page's own DevTools session came from. A frame
 * that lives in the page's process reports through the page's session, so its
 * console and network events carry only an execution context or a frame id;
 * this maps them to the origin of that frame. The main frame maps to nothing.
 */

import type { CDPSession } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asRecord } from "../../utils/unknown-record.js";

export class FrameOrigins {
  private mainFrameId: string | undefined;
  private readonly byFrame = new Map<string, string>();
  private readonly frameOfContext = new Map<number, string>();

  /** Follow `cdp`'s execution contexts (replayed by `Runtime.enable`) and note its main frame. */
  watch(cdp: CDPSession): () => void {
    const created = (event: unknown): void => {
      const context = asRecord(asRecord(event)?.context);
      const aux = asRecord(context?.auxData);
      const frameId = typeof aux?.frameId === "string" ? aux.frameId : undefined;
      const origin = typeof context?.origin === "string" ? context.origin : "";
      if (!frameId || !origin || aux?.isDefault === false) return;
      if (typeof context?.id === "number") this.frameOfContext.set(context.id, frameId);
      this.byFrame.set(frameId, origin);
    };
    const destroyed = (event: unknown): void => {
      const id = asRecord(event)?.executionContextId;
      if (typeof id === "number") this.frameOfContext.delete(id);
    };
    const cleared = (): void => this.frameOfContext.clear();
    cdp.on("Runtime.executionContextCreated", created);
    cdp.on("Runtime.executionContextDestroyed", destroyed);
    cdp.on("Runtime.executionContextsCleared", cleared);
    void cdp
      .send("Page.getFrameTree")
      .then((tree) => {
        this.mainFrameId = tree.frameTree.frame.id;
      })
      .catch((error: unknown) => {
        noteSuppressedError("browser-pane-frame-origin.tree", error, "probe");
      });
    return () => {
      cdp.off("Runtime.executionContextCreated", created);
      cdp.off("Runtime.executionContextDestroyed", destroyed);
      cdp.off("Runtime.executionContextsCleared", cleared);
    };
  }

  /** Origin of the subframe that owns `contextId`; undefined for the main frame or an unknown context. */
  ofContext(contextId: unknown): string | undefined {
    return typeof contextId === "number"
      ? this.ofFrame(this.frameOfContext.get(contextId))
      : undefined;
  }

  /** Origin of the subframe `frameId`; undefined for the main frame or an unknown frame. */
  ofFrame(frameId: unknown): string | undefined {
    if (typeof frameId !== "string" || frameId === this.mainFrameId) return undefined;
    return this.mainFrameId ? this.byFrame.get(frameId) : undefined;
  }
}
