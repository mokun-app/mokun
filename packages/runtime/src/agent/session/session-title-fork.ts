/**
 * Model session title — after the first exchange, one idle-fork side call asks
 * the conversation's own model for a short title and stores it in place of
 * the derived one (`session-title.ts`). It rides the idle-fork lane and sends through `buildWarmSideCall`, so on a warm surface the
 * server prefills only the brief. Every failure keeps the derived title.
 */

import { isValidSessionId } from "../../workspace/session-id.js";
import type { ForkServing } from "../warm-side-call-run.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { failOpenBounds } from "../../utils/deadline.js";
import { opClass, recordDuration, resolveDeadline } from "../../utils/learned-deadline.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { normalizeForeignThinkingMarkup } from "../dialect/foreign-markup.js";
import { outsideQuotes } from "../dialect/quoted-markup.js";
import { ensureSessionDb, getSessionRow } from "../../sessions/session-db.js";
import { updateSessionRecord } from "../../sessions/session-store.js";
import { cleanModelTitle, sessionTitleIsDerived } from "../../sessions/session-title.js";
import { buildWarmSideCall, looksLikeInBandToolCall } from "../side-call/warm-side-call.js";

/**
 * User messages up to which a chat still asks for a model title: the first
 * exchange, and one retry when that side call did not land.
 * @provenance design
 */
const TITLE_FORK_MAX_USER_TURNS = 2;

/**
 * Reply allowance for a title; the warm path adds its thinking surcharge.
 * @provenance cap
 */
const TITLE_REPLY_TOKENS = 64;

/**
 * Prior for how long a title may take before it is discarded, until the model has latency samples.
 * @provenance prior
 */
const TITLE_DEADLINE_MS = 20_000;

/** Ephemeral tail brief appended to the chat fork prefix (a suffix only — KV discipline). */
export const SESSION_TITLE_FORK_NUDGE = `[SESSION TITLE — INTERNAL]
/no_think Do not answer the user. Do not call tools.
Write a title for the conversation above, for a list of chats: 2 to 6 words naming its topic or task, in the language the user writes in. No quotes, no emoji, no closing punctuation.
Reply with only the title.`;

interface TitleSourceMessage {
  role: string;
  text?: string;
}

function storedTitleRow(sessionId: string): { title: string | undefined } | undefined {
  if (!isValidSessionId(sessionId)) return undefined;
  const row = getSessionRow(ensureSessionDb(), sessionId);
  return row ? { title: row.title ?? undefined } : undefined;
}

/**
 * True when the stored chat has answered its first message and still shows
 * the derived title — the one moment a model title is worth a side call.
 */
export function sessionTitlePending(
  sessionId: string,
  messages: readonly TitleSourceMessage[]
): boolean {
  const userTurns = messages.filter((m) => m.role === "user" && m.text?.trim()).length;
  if (userTurns === 0 || userTurns > TITLE_FORK_MAX_USER_TURNS) return false;
  if (!messages.some((m) => m.role === "assistant" && m.text?.trim())) return false;
  const stored = storedTitleRow(sessionId);
  return stored !== undefined && sessionTitleIsDerived(stored.title, messages);
}

/**
 * Store `title` when the chat still shows its derived title. Checked on the
 * record the write lands on, so a rename made while the side call ran wins.
 * Not activity: the chat keeps its place in the sidebar.
 */
export function replaceDerivedSessionTitle(sessionId: string, title: string): boolean {
  return updateSessionRecord(sessionId, (data) => {
    if (!sessionTitleIsDerived(data.title, data.messages)) return false;
    data.title = title;
    return true;
  });
}

/** A title reply without any leaked thinking block; undefined when it is an in-band tool call. */
export function visibleTitleReply(raw: string): string | undefined {
  if (looksLikeInBandToolCall(raw)) return undefined;
  return outsideQuotes(raw, normalizeForeignThinkingMarkup)
    .replace(/<think>[\s\S]*?<\/think>/gu, "")
    .replace(/<think>[\s\S]*$/u, "");
}

/** The title in a reply, with any leaked thinking block removed first. */
export function titleFromReply(raw: string): string | undefined {
  const visible = visibleTitleReply(raw);
  return visible === undefined ? undefined : cleanModelTitle(visible);
}

/**
 * One title side call on the chat prefix: `brief` as the last user turn, the
 * model's raw reply back. Undefined on abort, timeout, error or a cut-off
 * reply. Never throws; `op` names the learned deadline.
 */
export async function askTitleModel(input: {
  op: string;
  brief: string;
  replyTokens: number;
  prefix: ProviderMessage[];
  serving: ForkServing;
  signal: AbortSignal;
}): Promise<string | undefined> {
  if (input.signal.aborted || input.prefix.length === 0) return undefined;
  const { gateway, modelId, surface } = input.serving;
  const key = opClass("generate", input.op, modelId);
  const deadline = resolveDeadline(key, failOpenBounds(TITLE_DEADLINE_MS));
  const { request } = buildWarmSideCall({
    brief: input.brief,
    replyTokens: input.replyTokens,
    surface,
    isolated: {
      modelId,
      messages: [...input.prefix, { role: "user", content: input.brief }],
      enableThinking: false
    }
  });
  // The deadline cuts the request, not only its answer: on a one-slot local
  // server whose cache was evicted, a title over a long chat re-prefills the
  // whole history for minutes while the next turn waits behind it.
  const cut = AbortSignal.timeout(deadline.ms);
  const started = performance.now();
  let choice;
  try {
    const response = await gateway.createChatCompletion(
      request,
      AbortSignal.any([input.signal, cut])
    );
    choice = response.choices[0];
  } catch (error) {
    if (cut.aborted && !input.signal.aborted) {
      recordDuration(key, deadline.ms, "timeout");
      return undefined;
    }
    recordDuration(key, performance.now() - started, "error");
    if (!input.signal.aborted) noteSuppressedError(input.op, error, "best-effort");
    return undefined;
  }
  recordDuration(key, performance.now() - started, "ok");
  if (input.signal.aborted || choice?.finish_reason === "length") return undefined;
  return choice?.message?.content ?? "";
}

/**
 * Ask the conversation's model for a title and store it. Returns the stored
 * title; undefined on abort, timeout, error, an unusable reply, or when the
 * title is no longer the derived one. Never throws.
 */
export async function runSessionTitleFork(input: {
  sessionId: string;
  /** Chat-stable prefix (system + memory + history), as auto-memory forks it. */
  prefix: ProviderMessage[];
  /** Where the conversation is served — pinned by the caller, never read live. */
  serving: ForkServing;
  signal: AbortSignal;
}): Promise<string | undefined> {
  const reply = await askTitleModel({
    op: "session-title",
    brief: SESSION_TITLE_FORK_NUDGE,
    replyTokens: TITLE_REPLY_TOKENS,
    prefix: input.prefix,
    serving: input.serving,
    signal: input.signal
  });
  const title = titleFromReply(reply ?? "");
  if (!title) return undefined;
  return replaceDerivedSessionTitle(input.sessionId, title) ? title : undefined;
}
