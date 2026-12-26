/**
 * Verbatim output and failure text of a tool result for the expanded row:
 * shell, search and MCP results show what the tool printed, any failure shows
 * its whole text without the outcome lead the harness put in front of it.
 */

import { truncate } from "../../utils/text-utils.js";
import { asRecord, isRecord } from "../../utils/unknown-record.js";
import {
  formatToolResultChrome,
  type ToolResultChromeKind
} from "../../tools/tool-result/tool-result-outcome.js";
import type { StepDetailOutput } from "../../contracts/presentation-types.js";
import { countSearchMatchLines } from "./result-evidence.js";
import { TOOL_OUTCOME_HEAD } from "../../contracts/tool-outcome-head.js";

const CHROME_KINDS: readonly ToolResultChromeKind[] = ["success", "failure", "warning", "info"];
const LEADS = [...CHROME_KINDS.map(formatToolResultChrome), "Error:", "[✗]", "[✓]"];
const LEAD_RE = new RegExp(
  `^(?:${LEADS.map((lead) => lead.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\s*`,
  "i"
);

/** The text without the harness's outcome lines (`[TOOL OUTCOME] status=…`), which only the model reads. */
function withoutOutcomeLines(text: string): string {
  return text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith(TOOL_OUTCOME_HEAD))
    .join("\n");
}

/** The text without outcome leads (`Failed: Error:`), repeated leads included, and without outcome lines. */
export function withoutOutcomeLead(text: string): string {
  const unwrapped = text.trimStart().startsWith("<error>")
    ? text.replace(/<\/?[a-z]+>/g, "")
    : text;
  let value = withoutOutcomeLines(unwrapped).trim();
  for (let guard = 0; guard < 4; guard += 1) {
    const next = value.replace(LEAD_RE, "");
    if (next === value) break;
    value = next;
  }
  return value.trim();
}

const THROWN_FAILURE_RE = /^\[tool \S+ execution failed: ([\s\S]*)\]$/;

/**
 * A tool that threw reaches the row as `[tool <name> execution failed: <message>]`,
 * and the message is often the JSON diagnostic envelope the model reads. The row
 * shows the message inside, so its error fields are found like any other result's.
 */
export function withoutThrownFailureWrapper(body: string): string {
  const inner = THROWN_FAILURE_RE.exec(body.trim())?.[1];
  return inner === undefined ? body : inner.trim();
}

function errorString(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  return isRecord(value) && typeof value.message === "string" ? value.message : undefined;
}

/** The sentences a record says about a failure: its error, message, detail and hint, without outcome leads. */
export function errorLines(record: Record<string, unknown>): string[] {
  const lines: string[] = [];
  // `result` is where a tool-result envelope (`{ ok, kind, result: { message } }`) keeps its message.
  for (const value of [record.error, record.message, record.detail, record.hint, record.result]) {
    const text = errorString(value);
    if (text === undefined) continue;
    const line = withoutOutcomeLead(text);
    if (line && !lines.includes(line)) lines.push(line);
  }
  return lines;
}

/** The whole failure: a JSON result's error fields, else its text; never shortened. */
export function failureText(body: string, record: Record<string, unknown> | null): string {
  const lines = record ? errorLines(record) : [];
  return lines.length > 0 ? lines.join("\n") : withoutOutcomeLead(body);
}

/** Verbatim output cut to `previewChars`; undefined for nothing to show. */
export function outputBlock(
  text: string,
  previewChars: number,
  extra: { command?: string; exitCode?: number } = {}
): StepDetailOutput | undefined {
  const value = text.trimEnd();
  if (!value.trim()) return undefined;
  const preview = truncate(value, previewChars, "");
  return {
    preview,
    truncated: preview.length < value.length,
    ...(extra.command ? { command: extra.command } : {}),
    ...(extra.exitCode !== undefined ? { exitCode: extra.exitCode } : {})
  };
}

const OUTPUT_FIELDS = ["output", "output_tail", "stdout"] as const;
const EXIT_TEXT_RES = [/^\(exit (\d+)\b/, /; exit (\d+)\)\s*$/m];

/** The text of the terminals a `read_terminal` result lists, headed by their command when several. */
function terminalsText(record: Record<string, unknown>): string | undefined {
  if (!Array.isArray(record.terminals)) return undefined;
  const open = record.terminals
    .map(asRecord)
    .filter((terminal): terminal is Record<string, unknown> => terminal !== undefined);
  const shown = open.filter(
    (terminal) => typeof terminal.text === "string" && terminal.text.trim()
  );
  if (shown.length === 0) return undefined;
  return shown
    .map((terminal) => {
      const head =
        shown.length > 1 && typeof terminal.command === "string" ? `$ ${terminal.command}\n` : "";
      return `${head}${String(terminal.text).trimEnd()}`;
    })
    .join("\n\n");
}

/** What a shell result printed: a task result's `output` field, or the plain text; undefined for a record with none. */
function shellText(body: string, record: Record<string, unknown> | null): string | undefined {
  const field =
    (record && OUTPUT_FIELDS.map((key) => record[key]).find((v) => typeof v === "string")) ??
    (record ? terminalsText(record) : undefined);
  if (record && typeof field !== "string") return undefined;
  return typeof field === "string" ? field : body;
}

/** The exit code a shell result states (a record's `exit_code`, or `(exit N` in its text); NaN when it states none. */
function shellCode(toolName: string, text: string, record: Record<string, unknown> | null): number {
  const named = Number(EXIT_TEXT_RES.map((re) => re.exec(text.trim())?.[1]).find(Boolean));
  // A foreground run that did not fail says nothing about its code: it exited 0.
  if (typeof record?.exit_code === "number") return record.exit_code;
  if (Number.isFinite(named)) return named;
  return !record && toolName === "shell_exec" ? 0 : Number.NaN;
}

/** The exit code of a shell result, or undefined when it is not known. */
export function shellExitCode(
  toolName: string,
  body: string,
  record: Record<string, unknown> | null
): number | undefined {
  const text = shellText(body, record) ?? body;
  const code = shellCode(toolName, text, record);
  return Number.isFinite(code) ? code : undefined;
}

/** A shell result: the real output (a task result's `output` field, or the plain text) and its exit code. */
export function shellOutput(
  toolName: string,
  body: string,
  record: Record<string, unknown> | null,
  args: Record<string, unknown> | undefined,
  previewChars: number
): StepDetailOutput | undefined {
  const text = shellText(body, record);
  if (text === undefined) return undefined;
  if (/^\(exit \d+: no output/.test(text.trim())) return undefined;
  const command = typeof args?.command === "string" ? args.command.trim() : undefined;
  const code = shellCode(toolName, text, record);
  return outputBlock(text, previewChars, {
    ...(command ? { command } : {}),
    ...(Number.isFinite(code) ? { exitCode: code } : {})
  });
}

/** `workspace_search` hits as they were found; a search without hits has nothing to add. */
export function searchOutput(body: string, previewChars: number): StepDetailOutput | undefined {
  return (countSearchMatchLines(body) ?? 0) > 0 ? outputBlock(body, previewChars) : undefined;
}

const DATA_FIRST_LINE_RE = /^[\w.-]+(?:\[\d+\](?:\{[^}]*\})?)?:(?:\s|$)/;
/** A file body printed with line numbers (`12: text`, `12#K4: text`): the lines are the content. */
const NUMBERED_LINE_RE = /^\d+(?:#\w+)?:(?:\s|$)/;

/**
 * A multi-line plain-text result (a listing, a file body) read as it is; a
 * numbered file body counts even when it is one line.
 * Structured dumps (JSON, `key:` lines, TOON tables) and single status lines
 * have no output of their own: their facts or their row say it.
 */
export function plainTextOutput(body: string, previewChars: number): StepDetailOutput | undefined {
  const text = body.trim();
  const [first = "", ...rest] = text.split("\n");
  if (NUMBERED_LINE_RE.test(first.trim())) return outputBlock(text, previewChars);
  if (!rest.some((line) => line.trim())) return undefined;
  if (/^[{[]/.test(first) || DATA_FIRST_LINE_RE.test(first.trim())) return undefined;
  return outputBlock(text, previewChars);
}

const RESULT_TEXT_KEYS = ["output", "stdout", "diff", "log"] as const;
const RESULT_LIST_KEYS = ["entries", "changes", "staged", "files", "commits", "branches"] as const;
const ROW_NAME_KEYS = ["name", "path", "subject", "message"] as const;

function rowLine(row: unknown): string | undefined {
  if (typeof row === "string") return row.trim() || undefined;
  if (!isRecord(row)) return undefined;
  const named = ROW_NAME_KEYS.map((key) => row[key]).find((value) => typeof value === "string");
  return typeof named === "string" ? named : undefined;
}

/** What a structured result lists or printed (a folder's entries, staged files, a document's changes). */
export function recordOutput(
  record: Record<string, unknown>,
  previewChars: number
): StepDetailOutput | undefined {
  const scopes = isRecord(record.result) ? [record, record.result] : [record];
  for (const scope of scopes) {
    for (const key of RESULT_TEXT_KEYS) {
      const value = scope[key];
      if (typeof value === "string" && value.trim()) return outputBlock(value, previewChars);
    }
    for (const key of RESULT_LIST_KEYS) {
      const rows = scope[key];
      if (!Array.isArray(rows)) continue;
      const lines = rows.map(rowLine).filter((line) => line !== undefined);
      if (lines.length > 0) return outputBlock(lines.join("\n"), previewChars);
    }
  }
  return undefined;
}

/** An MCP result as a person reads it: indented when it is a JSON record. */
export function mcpOutput(
  body: string,
  record: Record<string, unknown> | null,
  previewChars: number
): StepDetailOutput | undefined {
  return outputBlock(record ? JSON.stringify(record, null, 2) : body, previewChars);
}
