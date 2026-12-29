/** What every command and dialog works with: the store, the runtime, the overlay. */

import { realpathSync } from "node:fs";

import type { Component, OverlayHandle, TUI } from "@earendil-works/pi-tui";
import type { ImageProtocol } from "@earendil-works/pi-tui";

import type { ChatStore } from "../../tauri-gui/src/application/chat-store.js";
import { isRecord } from "../../tauri-gui/src/domain/is-record.js";

import { Draft } from "./draft.js";
import { cleanText, forDisplay } from "./runtime/sanitize.js";
import { Folds } from "./ui/folds.js";
import {
  BOX_HEIGHT_SHARE,
  ListPanel,
  PromptPanel,
  ReaderPanel,
  type ListOptions
} from "./ui/panel.js";

/** How long the outcome of a command stays in the footer. @provenance design */
const NOTICE_MS = 4_000;

export interface PromptField {
  setText(text: string): void;
  insertTextAtCursor(text: string): void;
}

export interface Command {
  name: string;
  /** A second name other clients taught people. */
  alias?: string;
  description: string;
  run(app: App, argument: string): void | Promise<void>;
}

export class App {
  notice: string | null = null;
  /** What is opened in the chat. */
  readonly folds = new Folds();
  /** Bell and terminal notification when a chat needs the person. */
  notifyWanted = true;
  /** The focused chat is also the desktop window's (a runtime without per-view focus). */
  sharedChat = false;
  sidebarWanted = true;
  petWanted = false;
  /** What goes with the next message. */
  readonly draft = new Draft();
  /** The text field of the screen; set once it exists. */
  prompt: PromptField | null = null;
  /** When the person last typed into the prompt; a question waits for the pause after it. */
  lastTyped = 0;
  /** Shows the runtime's waiting ask again after it was closed; set by the dialogs. */
  reopenAsk: () => void = () => {};
  /** How the terminal shows pictures; null when it cannot. */
  pictures: ImageProtocol = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly overlays: Array<{ handle: OverlayHandle; component: Component }> = [];
  readonly folder: string;

  constructor(
    readonly tui: TUI,
    readonly store: ChatStore,
    folder: string
  ) {
    this.folder = realpathSync(folder);
  }

  /** The snapshot to draw. A value sent back to the runtime comes from `original`. */
  view() {
    return forDisplay(this.store.getSnapshot());
  }

  refresh(): void {
    this.tui.requestRender();
  }

  rows(): number {
    return process.stdout.rows || 24;
  }

  /** A footer line; `ms: null` leaves it until the next one. */
  say(text: string, ms: number | null = NOTICE_MS): void {
    this.notice = cleanText(text);
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer =
      ms === null
        ? null
        : setTimeout(() => {
            this.notice = null;
            this.refresh();
          }, ms);
    this.refresh();
  }

  /**
   * A runtime call whose failure is the user's to see; `{ success: false }` is one too. The answer
   * is the display copy: what gets saved or sent back comes from `original`.
   */
  async call(method: string, params?: unknown): Promise<unknown> {
    const outcome = await this.store.executeRaw(method, params);
    if (outcome.kind !== "ok") throw new Error(outcome.message);
    const result = outcome.result;
    if (isRecord(result) && (result.success === false || typeof result.error === "string")) {
      const reason = result.error ?? result.reason;
      throw new Error(typeof reason === "string" ? reason : `${method} was refused`);
    }
    return forDisplay(result);
  }

  /** Runs a user action and reports its outcome in the footer. */
  attempt(action: () => Promise<unknown>, done?: string): void {
    action().then(
      () => (done ? this.say(done) : this.refresh()),
      (error: unknown) => this.say(error instanceof Error ? error.message : String(error))
    );
  }

  open(component: Component): () => void {
    const handle = this.tui.showOverlay(component, {
      width: "80%",
      minWidth: 40,
      maxHeight: `${BOX_HEIGHT_SHARE * 100}%`,
      anchor: "center"
    });
    this.overlays.at(-1)?.handle.setHidden(true);
    this.overlays.push({ handle, component });
    this.refresh();
    return () => {
      handle.hide();
      const at = this.overlays.findIndex((entry) => entry.handle === handle);
      if (at >= 0) this.overlays.splice(at, 1);
      const top = this.overlays.at(-1);
      top?.handle.setHidden(false);
      top?.handle.focus();
      this.refresh();
    };
  }

  hasOverlay(): boolean {
    return this.overlays.length > 0;
  }

  /** Escape on the top box, so that a box with its own meaning for it keeps it. */
  dismissTop(): void {
    this.overlays.at(-1)?.component.handleInput?.("\x1b");
  }

  closeAll(): void {
    for (const { handle } of this.overlays.splice(0)) handle.hide();
    this.refresh();
  }

  list(options: Omit<ListOptions, "onCancel">): { panel: ListPanel; close: () => void } {
    let close = () => {};
    const panel = new ListPanel({ ...options, onCancel: () => close() }, () => this.rows());
    close = this.open(panel);
    return { panel, close };
  }

  read(
    title: string,
    lines: (width: number) => string[],
    keys?: ConstructorParameters<typeof ReaderPanel>[4],
    { end = false, onClose = () => {} }: { end?: boolean; onClose?: () => void } = {}
  ): () => void {
    let hide = () => {};
    const close = () => {
      hide();
      onClose();
    };
    hide = this.open(new ReaderPanel(title, lines, close, () => this.rows(), keys, end));
    return close;
  }

  /** Puts an earlier text back into the prompt; sending it runs `submit` instead of a new message. */
  compose(label: string, text: string, submit: (text: string) => Promise<unknown>): void {
    this.closeAll();
    this.draft.editing = { label, submit: async (value) => submit(value) };
    this.prompt?.setText(text);
    this.refresh();
  }

  ask(
    title: string,
    lead: string[],
    submit: (value: string) => void,
    { secret = false, initial = "" }: { secret?: boolean; initial?: string } = {}
  ): void {
    let close = () => {};
    const done = (value: string) => {
      close();
      submit(value);
    };
    close = this.open(new PromptPanel(title, lead, done, () => close(), secret, initial));
  }

  confirm(title: string, lead: string[], yes: () => void): void {
    const { close } = this.list({
      title,
      lead,
      items: [
        { label: "Cancel", run: () => close() },
        {
          label: "Yes",
          run: () => {
            close();
            yes();
          }
        }
      ]
    });
  }
}
