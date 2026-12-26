/**
 * Outline chapter titles — the conversation outline lists one entry per user
 * request when the model marks no chapters, and a long request makes a long
 * entry. After a run, the idle fork lane asks the conversation's own model for
 * a short title of the newest untitled requests in ONE side call
 * (`askTitleModel`, the session-title path) and stores each on its user
 * message (`StoreMessage.requestTitle`); until then the outline shows the
 * clipped request. A request short enough to read as it is never costs a call.
 */

import type { AgentStore } from "../store/agent-store.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import type { ForkServing } from "../warm-side-call-run.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import {
  OUTLINE_MIN_ENTRIES,
  isOutlineRequest,
  requestTitle
} from "../presentation/conversation-outline.js";
import { askTitleModel, visibleTitleReply } from "./session-title-fork.js";
import { cleanModelTitle } from "../../sessions/session-title.js";
import { updateSessionRecord } from "../../sessions/session-store.js";

/**
 * Requests titled per side call, newest first: an old chat fills in over a few
 * idle windows instead of one flood.
 * @provenance design
 */
const REQUEST_TITLES_PER_CALL = 4;

/**
 * Longest request, in Latin equivalents, that the outline shows as it is.
 * @provenance design — about one outline row at the default width.
 */
const REQUEST_READS_AS_TITLE = 40;

/**
 * How much of a request the brief quotes, in Latin equivalents.
 * @provenance design
 */
const REQUEST_QUOTE_BUDGET = 160;

/**
 * Reply allowance for the numbered titles of one call.
 * @provenance cap
 */
const REQUEST_TITLES_REPLY_TOKENS = 160;

export interface PendingRequest {
  id: string;
  line: string;
}

function quote(line: string): string {
  return latinEquivalentLength(line) <= REQUEST_QUOTE_BUDGET
    ? line
    : `${line.slice(0, latinEquivalentCutIndex(line, REQUEST_QUOTE_BUDGET)).trimEnd()}…`;
}

/**
 * Failed side calls a request is offered for before it keeps its clipped text,
 * counted per process like the retry window of the session title.
 * @provenance design
 */
const REQUEST_TITLE_MAX_ATTEMPTS = 2;

const failedAttempts = new Map<string, number>();

function attemptKey(sessionId: string, id: string): string {
  return `${sessionId}\u0000${id}`;
}

function noteFailedAttempts(sessionId: string, pending: readonly PendingRequest[]): void {
  for (const { id } of pending) {
    const key = attemptKey(sessionId, id);
    failedAttempts.set(key, (failedAttempts.get(key) ?? 0) + 1);
  }
}

/**
 * The newest requests that still show raw text and are too long for it: none
 * when the outline lists marked chapters or has too few entries to float; a
 * request whose side calls failed {@link REQUEST_TITLE_MAX_ATTEMPTS} times is left out.
 */
export function pendingRequestTitles(
  sessionId: string,
  messages: readonly StoreMessage[]
): PendingRequest[] {
  if (messages.some((m) => m.presentation?.chapter)) return [];
  const requests = messages.filter(isOutlineRequest);
  if (requests.length < OUTLINE_MIN_ENTRIES) return [];
  return requests
    .filter(
      (m) =>
        !m.requestTitle &&
        latinEquivalentLength(requestTitle(m.text)) > REQUEST_READS_AS_TITLE &&
        (failedAttempts.get(attemptKey(sessionId, m.id)) ?? 0) < REQUEST_TITLE_MAX_ATTEMPTS
    )
    .slice(-REQUEST_TITLES_PER_CALL)
    .map((m) => ({ id: m.id, line: quote(requestTitle(m.text)) }));
}

/** Ephemeral tail brief appended to the chat fork prefix (a suffix only — KV discipline). */
export function requestTitlesBrief(pending: readonly PendingRequest[]): string {
  const numbered = pending.map((request, i) => `${i + 1}. ${request.line}`).join("\n");
  return `[SESSION TITLE — INTERNAL]
/no_think Do not answer the requests. Do not call tools.
Below are user requests from the conversation above. For each, write a title for a table of contents: 2 to 6 words naming its task, in the language of that request. No quotes, no emoji, no closing punctuation.
Reply with one line per request in the form "<number>. <title>" and nothing else.

${numbered}`;
}

/** Titles by request id from a numbered reply; lines that do not parse are skipped. */
export function parseRequestTitles(
  reply: string,
  pending: readonly PendingRequest[]
): Map<string, string> {
  const titles = new Map<string, string>();
  const visible = visibleTitleReply(reply);
  if (!visible) return titles;
  for (const line of visible.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s*[.):]\s*(.+)$/u.exec(line);
    const request = match ? pending[Number(match[1]) - 1] : undefined;
    const title = match ? cleanModelTitle(match[2] ?? "") : undefined;
    if (request && title && !titles.has(request.id)) titles.set(request.id, title);
  }
  return titles;
}

/**
 * Put the titles on the live chat and on its stored record. Not activity: a
 * titled request does not lift the chat in the sidebar.
 */
export function applyRequestTitles(
  sessionId: string,
  store: Pick<AgentStore, "setRequestTitles">,
  titles: ReadonlyMap<string, string>
): void {
  if (titles.size === 0) return;
  store.setRequestTitles(titles);
  updateSessionRecord(sessionId, (data) => {
    let changed = false;
    for (const message of data.messages) {
      const title = message.role === "user" ? titles.get(String(message.id)) : undefined;
      if (title && !message.requestTitle) {
        message.requestTitle = title;
        changed = true;
      }
    }
    return changed;
  });
}

/**
 * Title the pending requests with one side call and store the result.
 * Returns how many were titled; never throws, so every failure leaves the
 * clipped request in the outline.
 */
export async function runRequestTitleFork(input: {
  sessionId: string;
  store: Pick<AgentStore, "setRequestTitles">;
  pending: readonly PendingRequest[];
  prefix: ProviderMessage[];
  serving: ForkServing;
  signal: AbortSignal;
}): Promise<number> {
  if (input.pending.length === 0) return 0;
  const reply = await askTitleModel({
    op: "request-titles",
    brief: requestTitlesBrief(input.pending),
    replyTokens: REQUEST_TITLES_REPLY_TOKENS,
    prefix: input.prefix,
    serving: input.serving,
    signal: input.signal
  });
  if (input.signal.aborted) return 0;
  const titles =
    reply === undefined ? new Map<string, string>() : parseRequestTitles(reply, input.pending);
  applyRequestTitles(input.sessionId, input.store, titles);
  noteFailedAttempts(
    input.sessionId,
    input.pending.filter((request) => !titles.has(request.id))
  );
  return titles.size;
}
