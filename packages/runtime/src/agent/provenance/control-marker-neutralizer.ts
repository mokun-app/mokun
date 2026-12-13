/**
 * Control-marker neutralizer for text that did not come from the harness.
 *
 * The model is told that `<system-reminder>` blocks and bracketed notice heads
 * (`[AUTO VERIFY]`, `[RECOVERY MODE: …]`, the closed list in
 * `control-notice-heads.ts`) are the app talking. A web page, a
 * file, a command's output or another session's message can contain the same
 * bytes, so foreign text drops the marker's opening delimiter to its
 * full-width form: the content stays readable, but it does not read as an
 * app message. Deterministic and idempotent — the rewritten form is not itself
 * a marker, so applying it again changes nothing.
 *
 * Call it before the harness appends its own notices, never after.
 */

import { SYSTEM_REMINDER_TAG } from "../orchestrator/control-injection.js";
import { NOTICE_HEAD_PATTERN } from "../orchestrator/control-notice-heads.js";

const FULLWIDTH_LESS_THAN = "\uFF1C";
export const FULLWIDTH_LEFT_BRACKET = "\uFF3B";
const FULLWIDTH_HYPHEN_MINUS = "\uFF0D";

/**
 * Line markers the harness PARSES out of tool output rather than shows to the
 * model: the skill recovery block opener (`skills/skill-build-recovery.ts`).
 * Foreign text drops the first dash, so no parser reads it as the contract.
 */
const PARSED_MARKER_OPEN_RE = /-(?=--[ \t]*MOKUN LLM RECOVERY[ \t]*---)/gi;

/** `<system-reminder>` and `</system-reminder>`, whatever the spacing or case inside the tag. */
const CONTROL_TAG_OPEN_RE = new RegExp(`<(?=\\s*/?\\s*${SYSTEM_REMINDER_TAG}(?![\\w-]))`, "gi");

/** The opening of a submit-scoped canary comment (`<!--mokun-cx:…-->`): foreign text cannot plant one. */
const CANARY_OPEN_RE = /<(?=!--\s*mokun-cx:)/gi;

/**
 * A notice head. Not after an identifier character or a closing bracket: that
 * is an index (`table[ROW_KEY]`), not a line the harness wrote.
 */
const NOTICE_HEAD_OPEN_RE = new RegExp(`(?<![\\w$\\])}.])\\[(?=${NOTICE_HEAD_PATTERN})`, "g");

export function neutralizeControlMarkers(text: string): string {
  if (!text) return text;
  return text
    .replace(CONTROL_TAG_OPEN_RE, FULLWIDTH_LESS_THAN)
    .replace(CANARY_OPEN_RE, FULLWIDTH_LESS_THAN)
    .replace(NOTICE_HEAD_OPEN_RE, FULLWIDTH_LEFT_BRACKET)
    .replace(PARSED_MARKER_OPEN_RE, FULLWIDTH_HYPHEN_MINUS);
}
