/**
 * User input to the browser pane: one `browserPaneInput` request in flight at
 * a time, in order. What piles up meanwhile collapses — a move replaces a
 * trailing move, a wheel adds into a trailing wheel (at the latest pointer
 * position), typed text joins trailing text; clicks and keys are never merged
 * or dropped. Mirrors the Mac `BrowserPaneInputQueue`. A copy or cut is asked
 * through the same queue, so it sees the page after everything typed before it.
 */

import type { BrowserPaneUserInput } from "../../domain/browser-pane.js";

export function enqueueBrowserInput(
  pending: BrowserPaneUserInput[],
  input: BrowserPaneUserInput
): void {
  const last = pending[pending.length - 1];
  if (last?.kind === "move" && input.kind === "move") {
    pending[pending.length - 1] = input;
  } else if (last?.kind === "wheel" && input.kind === "wheel") {
    pending[pending.length - 1] = {
      ...input,
      deltaX: last.deltaX + input.deltaX,
      deltaY: last.deltaY + input.deltaY
    };
  } else if (last?.kind === "text" && input.kind === "text") {
    pending[pending.length - 1] = { kind: "text", text: last.text + input.text };
  } else {
    pending.push(input);
  }
}

/** What the runtime answered an input with: the page's selection for a copy / cut. */
export interface BrowserInputReply {
  text?: string;
}

export type BrowserClipboardInput = Extract<BrowserPaneUserInput, { kind: "copy" | "cut" }>;

export interface BrowserInputPump {
  send: (input: BrowserPaneUserInput) => void;
  /** The page's selection after the queued input; "" when there is none or the pump stopped. */
  ask: (input: BrowserClipboardInput) => Promise<string>;
  /** Drops what has not been sent (pane hidden / chat switched). */
  stop: () => void;
}

export function createBrowserInputPump(
  deliver: (input: BrowserPaneUserInput) => Promise<BrowserInputReply>
): BrowserInputPump {
  const pending: BrowserPaneUserInput[] = [];
  const askers = new Map<BrowserPaneUserInput, (text: string) => void>();
  let draining = false;
  let stopped = false;
  const drain = async (): Promise<void> => {
    draining = true;
    for (let next = pending.shift(); next && !stopped; next = pending.shift()) {
      const reply = await deliver(next).catch((): BrowserInputReply => ({}));
      askers.get(next)?.(reply.text ?? "");
      askers.delete(next);
    }
    draining = false;
  };
  const send = (input: BrowserPaneUserInput): void => {
    if (stopped) return;
    enqueueBrowserInput(pending, input);
    if (!draining) void drain();
  };
  return {
    send,
    ask: (input) => {
      if (stopped) return Promise.resolve("");
      return new Promise<string>((resolve) => {
        askers.set(input, resolve);
        send(input);
      });
    },
    stop: () => {
      stopped = true;
      pending.length = 0;
      for (const answer of askers.values()) answer("");
      askers.clear();
    }
  };
}
