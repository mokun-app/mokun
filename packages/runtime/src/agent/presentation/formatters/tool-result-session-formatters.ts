/** Summaries of `list_sessions` / `send_session_message` results for the GUI: titles and plain-word outcomes, no ids. */

import { phrase, textPhrase } from "../../../display-catalog/render-phrase.js";
import type { StepProseKey } from "../../../display-catalog/step-prose-en.js";
import {
  parseListedSessions,
  parseSentSessionMessage,
  parseSessionToolError
} from "../session-message-result.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { chromePhrase, linesOf } from "../../../tools/tool-result/result-phrase.js";

const STATUS_WORDS: Readonly<Record<string, StepProseKey>> = {
  running: "result.session.status_running",
  waiting_for_user: "result.session.status_waiting_for_user",
  failed: "result.session.status_failed",
  idle: "result.session.status_idle"
};

/** The session listing or the delivery outcome; a failed result reads as its error; null for any other tool or output. */
export function formatSessionMessageResult(
  toolName: string,
  rawOutput: string
): DisplayPhrase | null {
  if (toolName !== "list_sessions" && toolName !== "send_session_message") return null;
  if (!rawOutput.startsWith("{")) return null;
  const error = parseSessionToolError(rawOutput);
  if (error) return chromePhrase("failure", error);
  if (toolName === "list_sessions") return formatListing(rawOutput);
  const sent = parseSentSessionMessage(rawOutput);
  if (!sent) return null;
  const target = sent.title
    ? phrase("result.session.target_titled", { title: sent.title })
    : phrase("result.session.target_untitled");
  return phrase(
    sent.delivery === "steered" ? "result.session.sent_steered" : "result.session.sent_started",
    { target }
  );
}

function formatListing(rawOutput: string): DisplayPhrase | null {
  const sessions = parseListedSessions(rawOutput);
  if (!sessions) return null;
  if (sessions.length === 0) return phrase("result.session.none");
  const lines = [phrase("result.session.count", { count: sessions.length })];
  for (const session of sessions) {
    const word = STATUS_WORDS[session.status];
    const status = word ? phrase(word) : textPhrase(session.status);
    lines.push(
      phrase("result.session.row", {
        title: session.title,
        status: session.live ? status : phrase("result.session.status_saved", { status })
      })
    );
    if (session.lastRequest) {
      lines.push(phrase("result.session.latest_request", { request: session.lastRequest }));
    }
  }
  return linesOf(lines);
}
