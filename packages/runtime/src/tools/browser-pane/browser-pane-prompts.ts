/**
 * Page prompts: what a page asks of the BROWSER's own UI — an alert /
 * confirm / prompt / "leave site?" dialog, a passkey, a dropdown list, a file
 * chooser. Headless Chromium has no such UI: it silently dismissed dialogs,
 * failed passkeys, drew dropdowns off-screen and ignored file choosers. Here
 * each one becomes a structured prompt (`BrowserPaneState.prompt`, the active
 * tab's oldest) that clients render as a small window and the user answers
 * (`browserPanePrompt`); the answer settles the page's request. The agent
 * answers a page dialog (`dialog` action) and a file chooser (`upload`) the
 * same way; a passkey and an HTTP sign-in are the user's alone.
 */

import type { Page } from "playwright";

import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

import { truncate } from "../../utils/text-utils.js";
export type BrowserPaneDialogType = "alert" | "confirm" | "prompt" | "beforeunload";

export interface BrowserPaneSelectOption {
  label: string;
  disabled: boolean;
  /** `<optgroup>` label, when the option sits in one. */
  group?: string;
}

type PromptBody =
  | { kind: "dialog"; dialog: BrowserPaneDialogType; message: string; defaultValue?: string }
  | { kind: "passkey"; operation: "sign_in" | "create" }
  | {
      kind: "select";
      options: BrowserPaneSelectOption[];
      selected: number;
      /** The `<select>` box in viewport CSS px — where the list opens. */
      anchor: { x: number; y: number; width: number; height: number };
    }
  | { kind: "file"; multiple: boolean; accept?: string }
  /** The page answered 401 with a Basic, Digest or NTLM challenge: the user may sign in to `site` (the realm is the server's own text). */
  | { kind: "auth"; realm: string; scheme?: "basic" | "digest" | "ntlm" };

/** What clients show; `site` is the asking page's host. */
export type BrowserPanePrompt = { id: string; site: string } & PromptBody;
export type BrowserPanePromptInput = { site: string } & PromptBody;

/** The user's answer; `accept: false` = Cancel / close. */
export interface BrowserPanePromptAnswer {
  accept: boolean;
  /** `prompt()` dialog text. */
  value?: string;
  /** Chosen `select` option. */
  index?: number;
  /** Absolute paths the user picked for a file chooser. */
  files?: string[];
  /** `auth` sign-in; they live in memory for that origin and appear in no state, log or tool answer. */
  username?: string;
  password?: string;
}

interface Entry {
  prompt: BrowserPanePrompt;
  page: Page;
  /** Settles the page's request; never throws past `answer`. */
  settle: (answer: BrowserPanePromptAnswer) => Promise<void>;
  /** Page-side token (passkey / select) so the page can withdraw it. */
  token?: string;
  /** The address whose document this prompt belongs to: it survives that document's own commit. */
  forUrl?: string;
}

export class BrowserPanePrompts {
  private readonly entries: Entry[] = [];
  private nextId = 1;
  private readonly blockWaiters = new Set<{ page: Page; wake: () => void }>();

  constructor(private readonly onChange: () => void) {}

  /** Queue a prompt; returns its id. */
  open(
    page: Page,
    prompt: BrowserPanePromptInput,
    settle: Entry["settle"],
    token?: string,
    forUrl?: string
  ): string {
    const id = `prompt-${this.nextId++}`;
    this.entries.push({
      prompt: { ...prompt, id },
      page,
      settle,
      ...(token ? { token } : {}),
      ...(forUrl ? { forUrl } : {})
    });
    if (prompt.kind === "dialog") {
      for (const waiter of [...this.blockWaiters]) if (waiter.page === page) waiter.wake();
    }
    this.onChange();
    return id;
  }

  /**
   * Resolves once `page` shows a dialog (at once when it already does);
   * `cancel` drops the wait. The input that opened a dialog does not return
   * until the user answers it, so callers stop waiting on that input here.
   */
  whenBlocking(page: Page): { blocked: Promise<void>; cancel: () => void } {
    if (this.blocking(page)) return { blocked: Promise.resolve(), cancel: () => undefined };
    let waiter: { page: Page; wake: () => void } | undefined;
    const blocked = new Promise<void>((resolve) => {
      waiter = {
        page,
        wake: () => {
          this.blockWaiters.delete(waiter!);
          resolve();
        }
      };
      this.blockWaiters.add(waiter);
    });
    return { blocked, cancel: () => this.blockWaiters.delete(waiter!) };
  }

  /** The prompt the user sees: the active tab's oldest. */
  current(active: Page): BrowserPanePrompt | null {
    return this.entries.find((entry) => entry.page === active)?.prompt ?? null;
  }

  /** The oldest prompt of `kind` the page shows, wherever it sits in the queue. */
  find(page: Page, kind: BrowserPanePrompt["kind"]): BrowserPanePrompt | null {
    return (
      this.entries.find((entry) => entry.page === page && entry.prompt.kind === kind)?.prompt ??
      null
    );
  }

  /** A page dialog stops the page's scripts until it is answered. */
  blocking(active: Page): BrowserPanePrompt | null {
    return (
      this.entries.find((entry) => entry.page === active && entry.prompt.kind === "dialog")
        ?.prompt ?? null
    );
  }

  async answer(
    id: string,
    answer: BrowserPanePromptAnswer
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const index = this.entries.findIndex((entry) => entry.prompt.id === id);
    if (index < 0) return { ok: false, error: "The page no longer asks this." };
    const [entry] = this.entries.splice(index, 1);
    this.onChange();
    try {
      await entry!.settle(answer);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: unknownErrorMessage(error) };
    }
  }

  /** The page took a request back (aborted passkey, removed element). */
  withdraw(page: Page, token: string): void {
    this.remove((entry) => entry.page === page && entry.token === token);
  }

  /**
   * A page navigated or closed: its non-dialog prompts do not apply, except
   * one that belongs to the document the page just committed (`navigatedTo`).
   */
  dropPage(page: Page, options: { keepDialogs?: boolean; navigatedTo?: string } = {}): void {
    this.remove(
      (entry) =>
        entry.page === page &&
        !(options.keepDialogs && entry.prompt.kind === "dialog") &&
        !(entry.forUrl !== undefined && entry.forUrl === options.navigatedTo)
    );
  }

  /** Browser closing: every request is cancelled. */
  clear(): void {
    this.remove(() => true);
  }

  private remove(match: (entry: Entry) => boolean): void {
    const gone = this.entries.filter(match);
    if (gone.length === 0) return;
    for (const entry of gone) {
      this.entries.splice(this.entries.indexOf(entry), 1);
      void entry.settle({ accept: false }).catch((error: unknown) => {
        noteSuppressedError("browser-pane-prompts.cancel", error, "probe");
      });
    }
    this.onChange();
  }
}

/** One line for the agent: what the page is waiting on. */
export function describeBrowserPanePrompt(prompt: BrowserPanePrompt): string {
  switch (prompt.kind) {
    case "dialog":
      return prompt.dialog === "beforeunload"
        ? `a "Leave site?" dialog from ${prompt.site}`
        : `a ${prompt.dialog} dialog from ${prompt.site}: "${truncate(prompt.message, 160, "")}"`;
    case "passkey":
      return `a passkey request from ${prompt.site}`;
    case "select":
      return `a dropdown list on ${prompt.site}`;
    case "file":
      return `a file chooser on ${prompt.site}`;
    case "auth":
      return `an HTTP sign-in request from ${prompt.site}`;
  }
}

/** Page work that ran to the end, or was let go before it did. */
export type BrowserPanePageWork<T> =
  { settled: true; value: T } | { settled: false; reason: "dialog" | "timeout" | "aborted" };

/**
 * Waits for `work` on `page` unless the page opens a dialog first — Chromium
 * holds the input that opened one until the user answers it — or `timeoutMs`
 * passes, or `signal` aborts (the user stopped the turn). Work let go keeps
 * running and settles on its own.
 */
export async function untilPageBlocks<T>(
  prompts: Pick<BrowserPanePrompts, "whenBlocking">,
  page: Page,
  work: Promise<T>,
  timeoutMs?: number,
  signal?: AbortSignal
): Promise<BrowserPanePageWork<T>> {
  const watch = prompts.whenBlocking(page);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const letGo = new Promise<BrowserPanePageWork<T>>((resolve) => {
    void watch.blocked.then(() => resolve({ settled: false, reason: "dialog" }));
    onAbort = () => resolve({ settled: false, reason: "aborted" });
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => resolve({ settled: false, reason: "timeout" }), timeoutMs);
      timer.unref?.();
    }
  });
  try {
    const outcome = await Promise.race([
      work.then((value): BrowserPanePageWork<T> => ({ settled: true, value })),
      letGo
    ]);
    if (!outcome.settled) {
      work.catch((error: unknown) => {
        noteSuppressedError("browser-pane-prompts.released-page-work", error, "best-effort");
      });
    }
    return outcome;
  } finally {
    watch.cancel();
    if (timer) clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
}
