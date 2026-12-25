/**
 * What the session tools' results say, for the presentation plane
 * (`list_sessions`, `send_session_message`): one reader shared by the step's
 * title / subtitle / summary phrases and by the result body
 * (`formatters/tool-result-session-formatters.ts`). The target's title comes
 * from the result — the call only carries an id.
 */

import { parseJsonLenient } from "../dialect/json-repair.js";
import { asRecord } from "../../utils/unknown-record.js";
import { phrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { oneLine } from "./loose-list.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";

/** Title of a conversation that has none yet; the listing result carries it as is. */
export const UNTITLED_SESSION = "(untitled)";

/** Characters of the message shown as the step's subtitle.
 * @provenance cap */
const MESSAGE_PREVIEW_MAX = 72;
/** Characters of the session titles joined into the collapsed summary.
 * @provenance cap */
const TITLE_SUMMARY_MAX = 96;

export interface ListedSession {
  title: string;
  status: string;
  live: boolean;
  lastRequest?: string;
}

export interface SentSessionMessage {
  /** Absent when the target has no title yet. */
  title?: string;
  delivery: "steered" | "started";
}

function parseRecord(rawOutput: string | undefined): Record<string, unknown> | null {
  if (!rawOutput?.startsWith("{")) return null;
  const parsed = parseJsonLenient(rawOutput, { expectRoot: "object" });
  return parsed.ok ? (asRecord(parsed.value) ?? null) : null;
}

function resultRecord(rawOutput: string | undefined): Record<string, unknown> | null {
  const record = parseRecord(rawOutput);
  return record?.success === true ? record : null;
}

/** The reason a refused session tool call gives; null for a successful or foreign output. */
export function parseSessionToolError(rawOutput: string | undefined): string | null {
  const record = parseRecord(rawOutput);
  if (record?.success !== false) return null;
  return typeof record.error === "string" && record.error.trim()
    ? record.error
    : "Operation failed";
}

function sessionTitle(value: unknown): string | undefined {
  const title = typeof value === "string" ? oneLine(value, 80) : "";
  return title && title !== UNTITLED_SESSION ? title : undefined;
}

/** The sessions of a successful `list_sessions` result; null for any other output. */
export function parseListedSessions(rawOutput: string | undefined): ListedSession[] | null {
  const record = resultRecord(rawOutput);
  if (!record || !Array.isArray(record.sessions)) return null;
  const sessions: ListedSession[] = [];
  for (const entry of record.sessions) {
    const peer = asRecord(entry);
    if (!peer) continue;
    const lastRequest = typeof peer.lastRequest === "string" ? oneLine(peer.lastRequest, 120) : "";
    sessions.push({
      title: sessionTitle(peer.title) ?? UNTITLED_SESSION,
      status: typeof peer.status === "string" ? peer.status : "idle",
      live: peer.live === true,
      ...(lastRequest ? { lastRequest } : {})
    });
  }
  return sessions;
}

/** The delivery of a successful `send_session_message` result; null for any other output. */
export function parseSentSessionMessage(rawOutput: string | undefined): SentSessionMessage | null {
  const record = resultRecord(rawOutput);
  if (!record || (record.delivery !== "steered" && record.delivery !== "started")) return null;
  const title = sessionTitle(record.title);
  return { ...(title ? { title } : {}), delivery: record.delivery };
}

/** The step fields a session tool sets itself; the rest stay the generic rail's. */
export interface SessionStepPhrases {
  title?: DisplayPhrase;
  subtitle?: DisplayPhrase;
  summary?: DisplayPhrase;
}

/** Title, subtitle and summary of a session tool step: the message preview while it runs, the result once it settled. */
export function sessionStepPhrases(
  toolName: string,
  args: Record<string, unknown>,
  settledOutput: string | undefined
): SessionStepPhrases {
  if (toolName === "list_sessions") {
    const sessions = parseListedSessions(settledOutput);
    if (!sessions) return {};
    if (sessions.length === 0) return { summary: phrase("summary.no_other_sessions") };
    return {
      title: phrase("title.listed_sessions", { count: sessions.length }),
      summary: textPhrase(oneLine(sessions.map((s) => s.title).join(", "), TITLE_SUMMARY_MAX))
    };
  }
  if (toolName !== "send_session_message") return {};
  const message = oneLine(args.message, MESSAGE_PREVIEW_MAX);
  const sent = parseSentSessionMessage(settledOutput);
  return {
    ...(message ? { subtitle: textPhrase(message) } : {}),
    ...(sent
      ? {
          ...(sent.title
            ? { title: phrase("title.messaged_session_named", { title: sent.title }) }
            : {}),
          summary: phrase(
            sent.delivery === "steered" ? "summary.session_steered" : "summary.session_started"
          )
        }
      : {})
  };
}
