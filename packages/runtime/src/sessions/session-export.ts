/**
 * Session transcript export.
 *
 * Client of the session JSON — not a parallel store. Tool rows say what the app
 * shows (presentation label + the readable parts of its `detail`), never the
 * result the tool stored and never `modelText`. Secrets
 * go through `redactSessionTranscript`. Do not mint `export-policy.ts`.
 */

import type { StepDetail } from "../contracts/step-detail-types.js";
import { redactSessionTranscript } from "../utils/redaction.js";
import { truncate } from "../utils/text-utils.js";
import { APP_PALETTE } from "../utils/app-palette.generated.js";

export type SessionExportFormat = "markdown" | "html" | "json";

export interface SessionExportMessage {
  role?: string;
  text?: string;
  audience?: string;
  toolName?: string;
  /** A tool row whose call failed. */
  isError?: boolean;
  /** An answer as authored, where `text` adds citation links. Never exported. */
  modelText?: string;
  /** Set on a user-role row another conversation sent (`send_session_message`). */
  fromSession?: unknown;
  /** Set on a user-role row the runtime wrote about news on a pull request. */
  pullRequestNews?: unknown;
  presentation?: { title?: string; summary?: string; detail?: StepDetail } | null;
}

export interface SessionExportInput {
  title?: string;
  messages: SessionExportMessage[];
}

export interface SessionExportResult {
  filename: string;
  content: string;
  mimeType: string;
}

const MAX_TOOL_SUMMARY_CHARS = 800; // @provenance cap

function sanitizeFilename(name: string): string {
  const trimmed = name.replace(/[/\\:?%*|"<>]/g, "-").trim() || "Mokun Chat";
  return trimmed.slice(0, 80);
}

function exportTitle(input: SessionExportInput): string {
  const titled = input.title?.trim();
  if (titled) return titled.slice(0, 80);
  const firstUser = input.messages.find(
    (message) => message.role === "user" && typeof message.text === "string" && message.text.trim()
  );
  const line = firstUser?.text?.split("\n")[0]?.trim() ?? "";
  return line ? line.slice(0, 60) : "Mokun Chat";
}

function toolLabel(message: SessionExportMessage): string {
  const summary = message.presentation?.summary?.trim();
  if (summary) return summary;
  const title = message.presentation?.title?.trim();
  if (title) return title;
  return message.toolName?.trim() || "tool";
}

/** The parts of a row's expanded body a person reads; verbatim data behind a raw control stays out. */
function detailText(detail: StepDetail | undefined): string {
  if (!detail) return "";
  const { facts = [], checks = [], list, findings = [], output, failure } = detail;
  const lines = [
    ...facts.map((fact) => `${fact.label}: ${fact.value}`),
    ...checks.map(
      (check) =>
        `${check.passed ? "Passed" : "Failed"}: ${check.label}${check.note ? ` — ${check.note}` : ""}`
    ),
    ...(list?.records ?? []).map(
      (record) => `- ${record.title}${record.url ? ` (${record.url})` : ""}`
    ),
    ...(list?.moreLabel ? [list.moreLabel] : []),
    ...findings.map((finding) => `- ${finding}`)
  ];
  if (output && !list && output.rawLabel === undefined) {
    if (output.command) lines.push(`$ ${output.command}`);
    lines.push(output.truncated ? `${output.preview}…` : output.preview);
    if (output.exitCode) lines.push(`Exit code ${output.exitCode}`);
  }
  if (failure) lines.push(failure);
  return lines.join("\n");
}

export interface ExportTurn {
  heading: string;
  body: string;
  kind: "user" | "assistant" | "tool" | "notice";
  /** A tool step whose call failed. */
  failed?: true;
  /** A user-role turn another conversation sent, not the user. */
  fromSession?: true;
  /** A user-role turn with news on a pull request, written by the runtime. */
  pullRequestNews?: true;
}

/**
 * Visible export turns. Skips control-audience and empty rows; system notices
 * (run failures and the like, as the user saw them) only with `notices`.
 * With `storedToolText` a tool row carries its stored result instead of the
 * shown detail, for a model that reads what the tool returned.
 */
export function collectExportTurns(
  messages: readonly SessionExportMessage[],
  options: { notices?: boolean; storedToolText?: boolean } = {}
): ExportTurn[] {
  const turns: ExportTurn[] = [];
  for (const message of messages) {
    if (message.audience === "control") continue;
    // Redacted before any cut below: a secret split by a cut would leave a prefix no redactor matches.
    const text =
      typeof message.text === "string" ? redactSessionTranscript(message.text.trim()) : "";
    if (message.role === "user") {
      if (!text) continue;
      turns.push({
        heading: message.pullRequestNews ? "Pull request" : "You",
        body: text,
        kind: "user",
        ...(message.fromSession ? { fromSession: true as const } : {}),
        ...(message.pullRequestNews ? { pullRequestNews: true as const } : {})
      });
      continue;
    }
    if (message.role === "system") {
      if (options.notices && text) {
        turns.push({
          heading: "Notice",
          body: truncate(text, MAX_TOOL_SUMMARY_CHARS, "…"),
          kind: "notice"
        });
      }
      continue;
    }
    if (message.role === "assistant") {
      if (!text) continue;
      turns.push({ heading: "Mokun", body: text, kind: "assistant" });
      continue;
    }
    if (message.role === "tool") {
      const label = toolLabel(message);
      const said = options.storedToolText
        ? text
        : redactSessionTranscript(detailText(message.presentation?.detail).trim());
      const summary = said ? truncate(said, MAX_TOOL_SUMMARY_CHARS, "…") : "";
      const body = summary && summary !== label ? `${label}\n\n${summary}` : label;
      turns.push({
        heading: "Tool",
        body,
        kind: "tool",
        ...(message.isError ? { failed: true as const } : {})
      });
    }
  }
  return turns;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMarkdown(title: string, turns: readonly ExportTurn[], exportedAt: string): string {
  const parts = [`# ${title}`, "", `*Exported from Mokun — ${exportedAt}*`, "", "---", ""];
  let speaker = "";
  for (const turn of turns) {
    // A step is Mokun's own: it opens Mokun's section where the user spoke last.
    const heading = turn.kind === "tool" ? "Mokun" : turn.heading;
    if (heading !== speaker || turn.kind === "user") parts.push(`## ${heading}`, "");
    speaker = heading;
    if (turn.kind === "tool") {
      parts.push(`### ${turn.body.split("\n")[0]}`);
      const rest = turn.body.split("\n").slice(1).join("\n").trim();
      if (rest) parts.push("", rest);
      parts.push("");
      continue;
    }
    parts.push(turn.body, "");
  }
  return parts.join("\n");
}

function renderHtml(title: string, turns: readonly ExportTurn[], exportedAt: string): string {
  const body = turns
    .map((turn) => {
      const cls = turn.kind;
      const role = turn.kind === "tool" ? "Tool" : turn.heading;
      return `<section class="turn ${cls}"><div class="role">${escapeHtml(role)}</div><div class="text">${escapeHtml(turn.body)}</div></section>`;
    })
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
body { font-family: Georgia, serif; color: ${APP_PALETTE.light.ink}; background: #ffffff; max-width: 700px; margin: 32px auto; line-height: 1.55; font-size: 13px; }
h1 { font-size: 20px; margin-bottom: 2px; }
.meta { color: ${APP_PALETTE.light.inkMuted}; font-size: 11px; margin-bottom: 24px; }
.turn { margin-bottom: 18px; page-break-inside: avoid; }
.role { font-family: -apple-system, sans-serif; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: ${APP_PALETTE.light.accent}; margin-bottom: 4px; }
.turn.user .role { color: ${APP_PALETTE.light.inkSecondary}; }
.turn.tool .role { color: ${APP_PALETTE.light.success}; }
.text { white-space: pre-wrap; }
</style></head><body>
<h1>${escapeHtml(title)}</h1>
<div class="meta">Exported from Mokun — ${escapeHtml(exportedAt)}</div>
${body}
</body></html>`;
}

export function exportSessionTranscript(
  input: SessionExportInput,
  format: SessionExportFormat,
  exportedAt = new Date().toISOString()
): SessionExportResult {
  const title = exportTitle(input);
  const turns = collectExportTurns(input.messages);
  const raw =
    format === "html"
      ? renderHtml(title, turns, exportedAt)
      : renderMarkdown(title, turns, exportedAt);
  const content = redactSessionTranscript(raw);
  const filename =
    format === "html" ? `${sanitizeFilename(title)}.html` : `${sanitizeFilename(title)}.md`;
  return {
    filename,
    content,
    mimeType: format === "html" ? "text/html; charset=utf-8" : "text/markdown; charset=utf-8"
  };
}

export interface SessionJsonExportInput {
  id: string;
  title?: string;
  /** Full-fidelity messages (stored form), not the light export turns. */
  messages: Array<Record<string, unknown>>;
  /** The persisted record when one exists — columns and long-tail fields ride along. */
  record?: Record<string, unknown> | null;
}

/**
 * Full-fidelity JSON export in the `{schemaVersion, data}` envelope analysis
 * scripts read. Redacted like every other egress.
 */
export function exportSessionJson(
  input: SessionJsonExportInput,
  exportedAt = new Date().toISOString()
): SessionExportResult {
  const messages = redactSessionTranscript(input.messages);
  const firstUser = messages.find(
    (message) => message.role === "user" && typeof message.text === "string" && message.text.trim()
  );
  const firstUserText = typeof firstUser?.text === "string" ? firstUser.text.trim() : "";
  const title =
    input.title?.trim() ||
    (firstUserText ? truncate(firstUserText.split("\n")[0]!.trim(), 60, "") : "Mokun Chat");
  const createdAt =
    typeof input.record?.createdAt === "number"
      ? input.record.createdAt
      : typeof messages[0]?.createdAt === "number"
        ? messages[0].createdAt
        : Date.parse(exportedAt);
  const updatedAt =
    typeof input.record?.updatedAt === "number"
      ? input.record.updatedAt
      : typeof messages[messages.length - 1]?.createdAt === "number"
        ? messages[messages.length - 1]!.createdAt
        : Date.parse(exportedAt);
  const data: Record<string, unknown> = {
    ...(input.record ?? {}),
    id: input.id,
    title,
    createdAt,
    updatedAt,
    messages
  };
  const content = `${JSON.stringify({ schemaVersion: 1, data }, null, 2)}\n`;
  return {
    filename: `${sanitizeFilename(title)}.json`,
    content,
    mimeType: "application/json; charset=utf-8"
  };
}

export function normalizeExportFormat(raw: unknown): SessionExportFormat {
  if (raw === "html") return "html";
  if (raw === "json") return "json";
  return "markdown";
}
