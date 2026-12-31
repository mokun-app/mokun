// The one change signal per runtime for the surfaces beside the chat, and what they keep per runtime.
import { hostChangeSignal, type BrowserPaneCookieJar, type GitStripMonitor } from "@mokun/runtime";

import type { FocusCell } from "./focus-cell.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

export interface WorkbenchHub {
  readonly listeners: Set<() => void>;
  notify(): void;
  /** One strip per client view: the window and the phone may show different repos. */
  readonly strips: WeakMap<FocusCell, GitStripMonitor>;
  cookies?: BrowserPaneCookieJar;
}

const hubs = new WeakMap<GuiRuntimeContext, WorkbenchHub>();

/** One change signal per runtime: strip updates and every session's browser pane. */
export function workbenchHub(ctx: GuiRuntimeContext): WorkbenchHub {
  let hub = hubs.get(ctx);
  if (!hub) {
    const { listeners, notify } = hostChangeSignal(ctx);
    hub = { listeners, strips: new WeakMap(), notify };
    hubs.set(ctx, hub);
  }
  return hub;
}
