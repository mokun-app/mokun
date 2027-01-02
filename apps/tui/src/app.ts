/** What every command and dialog works with: the store, the runtime, the overlay. */

import { realpathSync } from "node:fs";

import type { Component, TUI } from "@earendil-works/pi-tui";
import type { ImageProtocol } from "@earendil-works/pi-tui";

import type { ChatStore } from "../../tauri-gui/src/application/chat-store.js";
import { isRecord } from "../../tauri-gui/src/domain/is-record.js";

import { Boxes } from "./boxes.js";
import { Draft, type DraftEdit } from "./draft.js";
import { cleanText, forDisplay } from "./runtime/sanitize.js";
import { Folds } from "./ui/folds.js";
import { card, frame } from "./ui/frame.js";
import { ListPanel, PromptPanel, type ListOptions } from "./ui/panel.js";
import { ReaderPanel, type ReaderOptions } from "./ui/reader.js";

/** How long the outcome of a command stays in the footer. @provenance design */
const NOTICE_MS = 4_000;

export interface PromptField extends Component {
  getExpandedText(): string;
  setText(text: string): void;
  insertTextAtCursor(text: string): void;
  paste(text: string): void;
  addToHistory(text: string): void;
}

interface AskOptions {
  /** Typed text shows as dots. */
  secret?: boolean;
  initial?: string;
  docked?: boolean;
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
  /** Names what runs in the runtime, in any chat; set by the connection. */
  running: () => Promise<string[]> = () => Promise.resolve([]);
  private readonly onEmptied = new Set<() => void>();
  /** Searches what the chat on screen shows; set by the terminal that draws it. */
  find: (text: string) => void = () => {};
  /** How the terminal shows pictures; null when it cannot. */
  pictures: ImageProtocol = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  readonly boxes: Boxes;
  readonly folder: string;

  constructor(
    readonly tui: TUI,
    readonly store: ChatStore,
    folder: string
  ) {
    this.folder = realpathSync(folder);
    this.boxes = new Boxes(tui, () => this.prompt);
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

  /** `docked` puts the box in the prompt's place, so that the chat behind it stays readable. */
  open(component: Component, docked = false): () => void {
    return this.boxes.show(component, docked);
  }

  hasOverlay(): boolean {
    return this.boxes.any();
  }

  dismissTop(): void {
    this.boxes.dismissTop();
  }

  closeAll(): void {
    this.boxes.closeAll();
  }

  list(
    options: Omit<ListOptions, "onCancel">,
    onCancel: () => void = () => {}
  ): { panel: ListPanel; close: () => void } {
    let close = () => {};
    const cancel = () => {
      close();
      onCancel();
    };
    const panel = new ListPanel({ ...options, onCancel: cancel }, () => this.rows());
    close = this.open(panel, options.docked);
    return { panel, close };
  }

  reader(
    options: ReaderOptions,
    onClose: () => void = () => {}
  ): { panel: ReaderPanel; close: () => void } {
    let hide = () => {};
    const close = () => {
      hide();
      onClose();
    };
    const panel = new ReaderPanel(options, close, () => this.rows());
    hide = this.open(panel);
    return { panel, close };
  }

  read(title: string, lines: ReaderOptions["lines"]): void {
    this.reader({ title, lines });
  }

  /** Text typed into a box that steps aside for it. */
  typeOn(data: string): void {
    this.lastTyped = Date.now();
    this.prompt?.handleInput?.(data);
  }

  /** Runs `then` whenever the prompt was sent or cleared, until the returned function is called. */
  whenEmptied(then: () => void): () => void {
    this.onEmptied.add(then);
    return () => void this.onEmptied.delete(then);
  }

  promptEmptied(): void {
    for (const then of [...this.onEmptied]) then();
  }

  /** Puts an earlier text back into the prompt; sending it runs `submit` instead of a new message. */
  compose(
    label: string,
    text: string,
    submit: (text: string) => Promise<unknown>,
    words: Pick<DraftEdit, "done" | "escape" | "over"> = {}
  ): void {
    this.closeAll();
    const before = this.draft.editing?.before ?? this.prompt?.getExpandedText() ?? "";
    this.draft.editing?.over?.();
    this.draft.editing = { label, before, submit: async (value) => submit(value), ...words };
    this.prompt?.setText(text);
    this.refresh();
  }

  /** The edit is over, saved or not. */
  endEdit(): void {
    const { editing } = this.draft;
    this.draft.editing = null;
    editing?.over?.();
    if (editing) this.prompt?.setText(editing.before);
    this.refresh();
  }

  /** The draft that was typed in one chat stays with it. */
  switchChat(from: string, to: string): void {
    if (this.draft.editing) this.endEdit();
    const text = this.draft.swap(from, to, this.prompt?.getExpandedText() ?? "");
    this.prompt?.setText(text);
  }

  /** Puts a text into a chat's prompt, now or when the chat opens. */
  handBack(chat: string, text: string): void {
    if (this.view().focusedSessionId === chat) this.prompt?.setText(text);
    else this.draft.leave(chat, text);
    this.refresh();
  }

  /** Returns what closes the box again. */
  ask(
    title: string,
    lead: string[],
    submit: (value: string) => void,
    { secret = false, initial = "", docked = false }: AskOptions = {}
  ): () => void {
    let close = () => {};
    const done = (value: string) => {
      close();
      submit(value);
    };
    const look = docked ? card : frame;
    const panel = new PromptPanel(title, lead, done, () => close(), secret, initial, look);
    close = this.open(panel, docked);
    return close;
  }

  confirm(title: string, lead: string[], yes: () => void): void {
    const { close } = this.list({
      title,
      lead,
      // Typing must not filter the way out away.
      filter: false,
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
