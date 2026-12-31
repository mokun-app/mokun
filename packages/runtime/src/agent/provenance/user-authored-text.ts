/**
 * What the user wrote, derived from a stored row or a provider history message.
 *
 * A user-role row is not always the user's own words: another session's
 * message (`fromSession`), the outside text an agent run is started with, and
 * the text an MCP server or a workspace command file expands to all arrive in
 * the user position. Memory extraction, the provenance whitelists, the resume
 * prompt and the agent seed ask this one predicate; none filters rows by
 * `fromSession` itself (`user-authored-text.inventory.test.ts`).
 *
 * Outside parts are found by structure: the text the submit declared
 * (`untrustedInput.text`) and the tagged blocks `wrapOutsideContent` writes
 * into the model-facing text, which survive a history rebuild where the
 * declaration does not.
 */

import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import { isSessionSourced } from "./session-sourced.js";

/** Tags the run prompt and a command expansion put around content the user did not write. */
export const OUTSIDE_CONTENT_TAGS = ["external_input", "command_content"] as const;
export type OutsideContentTag = (typeof OUTSIDE_CONTENT_TAGS)[number];

const OUTSIDE_BLOCK_RE = new RegExp(`<(${OUTSIDE_CONTENT_TAGS.join("|")})>[\\s\\S]*?</\\1>`, "g");

/** Heads the user's typed arguments that follow a tagged command expansion. */
export const COMMAND_ARGUMENTS_MARKER = "ARGUMENTS:";

/** What a history line says for a task whose only content is outside text. */
export const OUTSIDE_TASK_STUB = "Task started from outside content (see retained brief)";

/** Text that must not close the tag it sits in. */
export function inertIn(tag: OutsideContentTag, text: string): string {
  return text.replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`);
}

/** `text` inside a tag the predicate recognizes as not the user's own words. */
export function wrapOutsideContent(tag: OutsideContentTag, text: string): string {
  return `<${tag}>\n${inertIn(tag, text)}\n</${tag}>`;
}

/** Whether the model-facing text carries a tagged outside part. */
export function hasOutsideContent(source: string): boolean {
  return source !== source.replace(OUTSIDE_BLOCK_RE, "");
}

/** A store row (`text`, `untrustedInput`) or a provider history message (`content`). */
export interface UserAuthoredProbe {
  role: string;
  text?: string;
  content?: unknown;
  fromSession?: unknown;
  /** News on a pull request: the runtime worded the row. */
  pullRequestNews?: unknown;
  untrustedInput?: { text?: string } | undefined;
}

/**
 * The user's own text of a user-role row, or null when the row has none (not a
 * user row, another session's message, or news on a pull request). Declared and tagged outside parts
 * are cut out; the result may be empty.
 */
export function userAuthoredText(row: UserAuthoredProbe): string | null {
  if (row.role !== "user" || isSessionSourced(row) || row.pullRequestNews) return null;
  const source = typeof row.content === "string" ? row.content : (row.text ?? "");
  const authored = source.replace(OUTSIDE_BLOCK_RE, "");
  const declared = row.untrustedInput?.text?.trim();
  // A tagged block already carried the declared text out; cutting it again would eat the user's own words.
  if (!declared || authored !== source) return authored;
  const at = authored.indexOf(declared);
  return at < 0 ? authored : authored.slice(0, at) + authored.slice(at + declared.length);
}

/**
 * `authored` for a line of history; a row that carried an outside part and
 * little text of the user's own reads as the stub plus the arguments they typed,
 * so a task started by a command or a side task never shows as an empty request.
 */
export function authoredOrOutsideStub(source: string, authored: string, floor: number): string {
  const text = authored.trim();
  if (!hasOutsideContent(source)) return text;
  const args = text.replace(new RegExp(`^${COMMAND_ARGUMENTS_MARKER}\\s*`), "").trim();
  if (latinEquivalentLength(args) > floor)
    return text.startsWith(COMMAND_ARGUMENTS_MARKER) ? `${OUTSIDE_TASK_STUB}: ${args}` : text;
  return args ? `${OUTSIDE_TASK_STUB}: ${args}` : OUTSIDE_TASK_STUB;
}

/**
 * The user's own words — what may whitelist an action. Derived attachment
 * context is transported at user priority but its contents are untrusted
 * evidence, and a message another session sent or an outside part of a user
 * row is foreign input; none may whitelist itself.
 */
export function trustedUserTexts(messages: readonly UserAuthoredProbe[]): string[] {
  return messages
    .map((message) => userAuthoredText(message) ?? "")
    .filter((content) => content !== "" && !content.includes("[DOC_CONTEXT]"));
}
