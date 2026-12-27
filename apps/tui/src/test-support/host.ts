/** A real `App` over a recorded store and a screen that only collects the boxes it is asked to show. */

import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import type { TUI } from "@earendil-works/pi-tui";

import type { ChatStore } from "../../../tauri-gui/src/application/chat-store.js";
import { commandOutcomeOf } from "../../../tauri-gui/src/application/command-outcome.js";
import { INITIAL_CHAT_STORE_VIEW } from "../../../tauri-gui/src/application/chat-store-view.js";

import { App } from "../app.js";
import { isRecord } from "../commands/values.js";
import type { ListPanel } from "../ui/panel.js";

export interface TestHost {
  app: App;
  calls: Array<[string, unknown]>;
  /** The boxes opened and not yet closed, the top one last. */
  boxes: unknown[];
  top(): ListPanel;
  /** Runs a list row by its label and lets the calls it starts finish. */
  pick(label: string): Promise<void>;
}

export const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

export function testHost(
  answers: Record<string, unknown> = {},
  view: Record<string, unknown> = {}
): TestHost {
  const calls: Array<[string, unknown]> = [];
  const boxes: unknown[] = [];
  const tui = {
    requestRender: () => {},
    showOverlay: (component: unknown) => {
      boxes.push(component);
      const hide = () => void boxes.splice(boxes.indexOf(component), 1);
      return { hide, setHidden: () => {}, focus: () => {} };
    }
  } as unknown as TUI;
  const snapshot = { ...INITIAL_CHAT_STORE_VIEW, ...view };
  // An answer of `{ unknownMethod: true }` is an older runtime's refusal.
  const executeRaw = async (method: string, params: unknown): Promise<ExecuteOutcome> => {
    calls.push([method, params]);
    const answer = answers[method];
    if (isRecord(answer) && answer.unknownMethod === true) {
      return {
        kind: "envelopeError",
        id: "1",
        code: 404,
        message: `Unknown action: ${method}`
      };
    }
    return { kind: "ok", id: "1", result: answer ?? { success: true } };
  };
  const store = {
    getSnapshot: () => snapshot,
    executeRaw,
    command: async (method: string, params: unknown) =>
      commandOutcomeOf(await executeRaw(method, params))
  } as unknown as ChatStore;
  const app = new App(tui, store, process.cwd());
  const top = () => boxes.at(-1) as ListPanel;
  const pick = async (label: string) => {
    top().options.items.find((item) => item.label === label)!.run!();
    await settle();
  };
  return { app, calls, boxes, top, pick };
}
