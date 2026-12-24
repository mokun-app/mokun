/**
 * When is a message sent to a Mokun chat answered?
 *
 * "Not running" alone is wrong: right after a send (or while the message sits
 * in the composer queue behind a running turn) the chat can look idle before
 * the turn even started. The rule: the chat is not running AND an assistant
 * reply exists that was not there when the message was submitted — the
 * assistant text after OUR user message (matched by text, sent at or after
 * the submit), or, when that row cannot be found, an assistant message
 * created after the submit.
 */
import type { SessionActivity } from "../agent/session/session-activity.js";

export interface SettleMessage {
  role?: string;
  text?: string;
  createdAt?: number;
  audience?: string;
}

/** What was sent, and when (wall clock of this machine, same as the runtime's). */
export interface SubmitMark {
  text: string;
  submittedAt: number;
  /**
   * The send was queued behind a running turn: only a reply after OUR user
   * row counts (that turn's own reply also lands after the submit).
   */
  queued?: boolean;
}

export interface TurnProbe {
  /** `undefined`: the chat is not live in any runtime (idle, saved). */
  activity: SessionActivity | undefined;
  messages: readonly SettleMessage[];
}

export type TurnVerdict =
  | { kind: "settled"; reply: string }
  | { kind: "failed"; error: string }
  | { kind: "running" }
  | { kind: "waiting_for_user"; on: "permission" | "question" }
  /** Idle, but no reply yet: not started, queued, or a run that ended without text. */
  | { kind: "pending" };

/** The runtime stamps the user row slightly after our clock read. */
const USER_ROW_CLOCK_SLACK_MS = 2_000;

function visibleText(message: SettleMessage): string {
  if (message.audience === "control") return "";
  return typeof message.text === "string" ? message.text.trim() : "";
}

/** The last assistant text written for this submit, if any. */
export function replyForSubmit(
  messages: readonly SettleMessage[],
  mark: SubmitMark
): string | undefined {
  const sent = mark.text.trim();
  let userIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.role !== "user" || visibleText(message) !== sent) continue;
    if ((message.createdAt ?? 0) >= mark.submittedAt - USER_ROW_CLOCK_SLACK_MS) {
      userIndex = i;
      break;
    }
  }
  if (userIndex < 0 && mark.queued) return undefined;
  const candidates =
    userIndex >= 0
      ? messages.slice(userIndex + 1)
      : messages.filter((message) => (message.createdAt ?? 0) >= mark.submittedAt);
  let reply: string | undefined;
  for (const message of candidates) {
    if (message.role === "user" && userIndex >= 0) break; // the next submit's turn
    if (message.role === "assistant" && visibleText(message)) reply = visibleText(message);
  }
  return reply;
}

export function judgeTurn(probe: TurnProbe, mark: SubmitMark): TurnVerdict {
  const activity = probe.activity;
  if (activity?.pendingPermission) return { kind: "waiting_for_user", on: "permission" };
  if (activity?.pendingUserInput) return { kind: "waiting_for_user", on: "question" };
  if (activity?.generating) return { kind: "running" };
  const reply = replyForSubmit(probe.messages, mark);
  if (reply !== undefined) return { kind: "settled", reply };
  if (activity?.phase === "failed" && hasOwnUserRow(probe.messages, mark)) {
    return { kind: "failed", error: activity.error ?? "the run failed" };
  }
  return { kind: "pending" };
}

function hasOwnUserRow(messages: readonly SettleMessage[], mark: SubmitMark): boolean {
  const sent = mark.text.trim();
  return messages.some(
    (message) =>
      message.role === "user" &&
      visibleText(message) === sent &&
      (message.createdAt ?? 0) >= mark.submittedAt - USER_ROW_CLOCK_SLACK_MS
  );
}

export interface WaitOptions {
  timeoutMs: number;
  intervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface WaitResult {
  verdict: TurnVerdict;
  waitedMs: number;
  polls: number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Poll until the turn settles or fails, or the deadline passes (last verdict then). */
export async function waitForTurn(
  probe: () => Promise<TurnProbe>,
  mark: SubmitMark,
  options: WaitOptions
): Promise<WaitResult> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const interval = options.intervalMs ?? 1_000;
  const startedAt = now();
  let polls = 0;
  for (;;) {
    const verdict = judgeTurn(await probe(), mark);
    polls += 1;
    if (verdict.kind === "settled" || verdict.kind === "failed") {
      return { verdict, waitedMs: now() - startedAt, polls };
    }
    const remaining = startedAt + options.timeoutMs - now();
    if (remaining <= 0) return { verdict, waitedMs: now() - startedAt, polls };
    await sleep(Math.min(interval, remaining));
  }
}
