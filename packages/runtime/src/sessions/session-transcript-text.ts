/**
 * A chat as bounded plain text for another agent: the same visible turns the
 * transcript export shows (`sessions/session-export.ts` — control-audience rows
 * skipped, failures and notices as the user saw them; tool rows with their
 * stored result, which a model needs whole), secrets redacted, control markers neutralized, the newest
 * turns kept when the budget runs out. Every cut says so in the text.
 * Readers: `mokun_read_chat` (external MCP clients) and `read_session`.
 */
import { neutralizeControlMarkers } from "../utils/control-marker-neutralizer.js";
import {
  collectExportTurns,
  type ExportTurn,
  type SessionExportMessage
} from "./session-export.js";
import { authoredAnswerText } from "../utils/authored-answer-text.js";
import { redactSessionTranscript } from "../utils/redaction.js";
import { latinEquivalentCutIndex, latinEquivalentLength } from "../utils/text-segmentation.js";

export interface TranscriptTextOptions {
  /** Keep only the last N visible turns (before `skipTurns` newest ones are set aside). */
  lastTurns: number;
  /** Budget for the turns in Latin-character equivalents (oldest dropped first). */
  maxChars: number;
  /** Visible turns to skip from the newest end — pages back through a long chat. */
  skipTurns?: number;
}

export interface TranscriptText {
  text: string;
  shownTurns: number;
  /** Visible turns before the shown ones. */
  omittedTurns: number;
  /** Visible turns after the shown ones (skipped). */
  omittedLaterTurns: number;
}

const TURN_CUT_MARK = "… [turn truncated]";

const userHeading = (turn: ExportTurn): string =>
  turn.pullRequestNews ? "Pull request news" : "User";

function renderTurn(turn: ExportTurn): string {
  const oneLine = turn.body.replace(/\s*\n+\s*/g, " — ");
  if (turn.kind === "tool") return `[${turn.failed ? "Tool step failed" : "Tool step"}] ${oneLine}`;
  if (turn.kind === "notice") return `[Notice] ${oneLine}`;
  const heading =
    turn.kind === "assistant" ? "Mokun" : turn.fromSession ? "Session message" : userHeading(turn);
  return `## ${heading}\n${turn.body}`;
}

export function renderTranscriptText(
  messages: readonly SessionExportMessage[],
  options: TranscriptTextOptions
): TranscriptText {
  const authored = messages.map((message) => {
    const { role = "", text = "", modelText } = message;
    return { ...message, text: authoredAnswerText({ role, text, modelText }) };
  });
  const turns = collectExportTurns(authored, { notices: true, storedToolText: true });
  const end = Math.max(0, turns.length - Math.max(0, Math.floor(options.skipTurns ?? 0)));
  const recent = turns.slice(Math.max(0, end - Math.max(1, options.lastTurns)), end);
  const blocks: string[] = [];
  let used = 0;
  for (let i = recent.length - 1; i >= 0; i--) {
    // Redacted before costing and cutting, so a cut never splits a secret into an unmatchable prefix.
    const block = redactSessionTranscript(renderTurn(recent[i]!));
    const cost = latinEquivalentLength(block);
    if (used + cost > options.maxChars) {
      if (blocks.length === 0) {
        blocks.unshift(
          `${block.slice(0, latinEquivalentCutIndex(block, options.maxChars))}${TURN_CUT_MARK}`
        );
      }
      break;
    }
    blocks.unshift(block);
    used += cost + 2;
  }
  const omittedTurns = end - blocks.length;
  const omittedLaterTurns = turns.length - end;
  const head = omittedTurns > 0 ? `(${omittedTurns} earlier turns not shown)\n\n` : "";
  const tail = omittedLaterTurns > 0 ? `\n\n(${omittedLaterTurns} later turns not shown)` : "";
  return {
    text:
      blocks.length === 0
        ? ""
        : neutralizeControlMarkers(redactSessionTranscript(`${head}${blocks.join("\n\n")}${tail}`)),
    shownTurns: blocks.length,
    omittedTurns,
    omittedLaterTurns
  };
}
