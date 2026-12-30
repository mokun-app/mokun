/** A real `App` over a recorded store and a screen that only collects the boxes it is asked to show. */

import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import type { TUI } from "@earendil-works/pi-tui";

import type { ChatStore } from "../../../tauri-gui/src/application/chat-store.js";
import { commandOutcomeOf } from "../../../tauri-gui/src/application/command-outcome.js";
import { INITIAL_CHAT_STORE_VIEW } from "../../../tauri-gui/src/application/chat-store-view.js";

import { App, type PromptField } from "../app.js";
import { Cover } from "../boxes.js";
import { isRecord } from "../commands/values.js";
import type { ListPanel } from "../ui/panel.js";

export interface TestHost {
  app: App;
  calls: Array<[string, unknown]>;
  /** The boxes opened and not yet closed, the top one last. */
  boxes: unknown[];
  /** What was written to the terminal itself. */
  written: string[];
  change(next: Record<string, unknown>): void;
  top(): ListPanel;
  /** Runs a list row by its label and lets the calls it starts finish. */
  pick(label: string): Promise<void>;
}

/** A prompt that only keeps its text and tells the app when it is emptied, as the real one does. */
export function testPrompt(app: App, history: string[] = []): PromptField {
  let text = "";
  const setText = (next: string) => {
    text = next;
    if (!text) app.promptEmptied();
  };
  return {
    getExpandedText: () => text,
    setText,
    insertTextAtCursor: (more) => setText(text + more),
    paste: (more) => setText(text + more),
    addToHistory: (entry) => void history.push(entry),
    handleInput: (data) => setText(text + data),
    render: () => [],
    invalidate: () => {}
  };
}

export const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

export function testHost(
  answers: Record<string, unknown> = {},
  view: Record<string, unknown> = {}
): TestHost {
  const calls: Array<[string, unknown]> = [];
  const boxes: unknown[] = [];
  const written: string[] = [];
  const listeners = new Set<() => void>();
  const tui = {
    requestRender: () => {},
    setFocus: () => {},
    terminal: { write: (data: string) => void written.push(data) },
    showOverlay: (cover: unknown) => {
      const component = cover instanceof Cover ? cover.inner : cover;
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
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    executeRaw,
    command: async (method: string, params: unknown) =>
      commandOutcomeOf(await executeRaw(method, params))
  } as unknown as ChatStore;
  const app = new App(tui, store, process.cwd());
  /** Docked boxes are the layout's to draw, so the screen never hears of them. */
  const shown = () => [app.boxes.docked(), ...boxes].filter((box) => box !== null);
  const top = () => shown().at(-1) as ListPanel;
  const pick = async (label: string) => {
    top().options.items.find((item) => item.label === label)!.run!();
    await settle();
  };
  return {
    app,
    calls,
    written,
    /** Changes the snapshot and tells whoever follows the store. */
    change: (next: Record<string, unknown>) => {
      Object.assign(snapshot, next);
      for (const listener of [...listeners]) listener();
    },
    get boxes() {
      return shown();
    },
    top,
    pick
  };
}
