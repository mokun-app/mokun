/**
 * The one bound on every page call the agent makes. A page that opens a dialog
 * stops answering scripts, a stuck renderer never answers, and a stopped turn
 * must not keep waiting: each call is let go on a dialog, on the learned
 * deadline, or on the turn's abort signal, and says which in a sentence the
 * model can act on. A fourth reason is the user driving the page: the call
 * waits for the hand-back before it starts (`gateOnUser`).
 */

import { paneDeadlineMs } from "./browser-pane-deadline.js";
import type { BrowserPaneDrive } from "./browser-pane-drive.js";
import { describeBrowserPanePrompt, type BrowserPanePrompt } from "./browser-pane-prompts.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { currentToolCallSignal } from "../../utils/tool-call-context.js";
import { currentIntentStep } from "./browser-pane-intent.js";

export const CRASHED_TAB_MESSAGE =
  "This tab crashed. Call reload to reopen it at the same address, or navigate elsewhere.";

/** What the agent is told while a dialog holds the page. */
export function pageWaitsMessage(prompt: BrowserPanePrompt): string {
  return `The page is waiting for the user to answer ${describeBrowserPanePrompt(prompt)} in the browser. Ask them to answer it, then try again.`;
}

/**
 * A page read, settle included: the read deadline plus the half action
 * deadline the settle before it may take.
 */
export function readBudgetMs(): number {
  return paneDeadlineMs("read") + Math.round(paneDeadlineMs("action") / 2);
}

type LetGo = "dialog" | "timeout" | "aborted" | "user";

/** What a call that waited for the user is told once the page is handed back. */
export const USER_DROVE_MESSAGE =
  "The user changed the page while you waited. Read the page again before you act on it.";

/** The same for a step of a batch or an Ablauf, which stops there. */
export const USER_DROVE_STEP_MESSAGE =
  "The user changed the page while you waited, so this step did not run. Read the page again before you continue.";

/** The sentence for a call that was let go. */
export function letGoMessage(
  reason: LetGo,
  session: BrowserPanePageSession | undefined,
  budgetMs: number
): string {
  if (reason === "aborted") return "Stopped: the turn was cancelled.";
  if (reason === "user") {
    return "The user is still driving the page in the browser pane. Ask them to hand it back, then try again.";
  }
  if (reason === "dialog" && session) {
    const prompt = session.prompts.blocking(session.page);
    if (prompt) return pageWaitsMessage(prompt);
  }
  return `The page did not answer within ${Math.round(budgetMs / 1_000)} s; it may be busy or stuck. Try again, or reload.`;
}

/**
 * `work` on the active tab, bounded. Throws the model-facing sentence when the
 * tab is crashed, waits on a dialog, runs out of `budgetMs` or the turn is
 * aborted; work let go keeps running and settles on its own.
 */
export async function guardedPageCall<T>(
  session: BrowserPanePageSession,
  work: () => Promise<T>,
  budgetMs: number = readBudgetMs()
): Promise<T> {
  if (session.activeCrashed) throw new Error(CRASHED_TAB_MESSAGE);
  const waiting = session.prompts.blocking(session.page);
  if (waiting) throw new Error(pageWaitsMessage(waiting));
  const signal = currentToolCallSignal();
  const done = await session.untilBlocked(work(), {
    timeoutMs: budgetMs,
    ...(signal ? { signal } : {})
  });
  if (done.settled) return done.value;
  throw new Error(letGoMessage(done.reason, session, budgetMs));
}

/** Whether a page call may start: it may, with a sentence for the answer, or it is let go with one. */
export type UserGate = { go: true; note?: string } | { go: false; message: string };

/**
 * While the user drives, the call waits for the hand-back, bounded by the
 * learned deadline and the turn's abort signal. After the user drove, the page
 * is not what the model last read: a single call goes on and says so, a step of
 * a batch or an Ablauf stops, since the steps after it were planned for the old
 * page.
 */
export async function gateOnUser(drive: BrowserPaneDrive): Promise<UserGate> {
  if (drive.driving) {
    const outcome = await drive.untilReleased(currentToolCallSignal());
    if (outcome === "aborted") return { go: false, message: letGoMessage("aborted", undefined, 0) };
    if (outcome === "timeout") return { go: false, message: letGoMessage("user", undefined, 0) };
  }
  if (!drive.consumeChange()) return { go: true };
  return currentIntentStep()
    ? { go: false, message: USER_DROVE_STEP_MESSAGE }
    : { go: true, note: USER_DROVE_MESSAGE };
}
