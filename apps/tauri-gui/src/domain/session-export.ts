/**
 * Session export plane: Markdown and print-friendly HTML transcripts built
 * from the wire messages. Port of Swift `Chat/ChatExporter.swift`; the runtime
 * `exportSession` is preferred at the command layer, this is the offline
 * fallback (and the shared shape for tests).
 */

import { readChatMessage, isUserVisible, type ChatMessage } from "./presentation.js";
import { uiText } from "../i18n/ui-text.js";
import { formatLocale } from "./ui-locale.js";

function escapeHTML(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function safeDate(now: number): string {
  try {
    return new Date(now).toLocaleString(formatLocale);
  } catch {
    return "";
  }
}

function sortVisible(messages: readonly unknown[]): ChatMessage[] {
  const parsed: ChatMessage[] = [];
  for (const raw of messages) {
    const message = readChatMessage(raw);
    if (message && isUserVisible(message)) parsed.push(message);
  }
  return parsed.sort((a, b) => a.order - b.order);
}

function toolLabel(message: ChatMessage): string {
  return (
    message.presentation?.summary ??
    message.presentation?.title ??
    message.toolName ??
    uiText("app.domain.export.tool")
  );
}

/** First user line, trimmed to 60 chars; "Mokun Chat" when absent. */
export function suggestedSessionTitle(messages: readonly unknown[]): string {
  const first = sortVisible(messages).find((message) => message.role === "user");
  if (!first) return "Mokun Chat";
  const line = first.text.split("\n")[0] ?? first.text;
  const trimmed = line.trim();
  return trimmed.length === 0 ? "Mokun Chat" : trimmed.slice(0, 60);
}

function exportText(message: ChatMessage): string {
  const text = message.text.trim();
  if (message.role === "tool") {
    const label = toolLabel(message);
    if (text.length === 0) return label;
    if (label.length === 0) return text;
    return text === label ? label : `${label}\n\n${text}`;
  }
  return text;
}

export interface SessionExportOptions {
  title: string;
  now?: number;
}

export function buildSessionMarkdown(
  messages: readonly unknown[],
  { title, now = Date.now() }: SessionExportOptions
): string {
  let out = `# ${title}\n\n`;
  out += `*${uiText("app.domain.export.exportedFrom", { date: safeDate(now) })}*\n\n---\n\n`;
  for (const message of sortVisible(messages)) {
    const text = exportText(message);
    if (text.length === 0) continue;
    if (message.role === "user") out += `## ${uiText("app.domain.export.you")}\n\n${text}\n\n`;
    else if (message.role === "assistant") out += `## Mokun\n\n${text}\n\n`;
    else if (message.role === "tool") out += `### ${toolLabel(message)}\n\n${text}\n\n`;
  }
  return out;
}

export function buildSessionHtml(
  messages: readonly unknown[],
  { title, now = Date.now() }: SessionExportOptions
): string {
  let body = "";
  for (const message of sortVisible(messages)) {
    if (message.role === "system") continue;
    const text = exportText(message);
    if (text.length === 0) continue;
    const role =
      message.role === "user"
        ? uiText("app.domain.export.you")
        : message.role === "assistant"
          ? "Mokun"
          : uiText("app.domain.export.tool");
    const cls =
      message.role === "user" ? "user" : message.role === "assistant" ? "assistant" : "tool";
    body += `<section class="turn ${cls}"><div class="role">${role}</div><div class="text">${escapeHTML(
      text
    )}</div></section>`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body { font-family: Georgia, serif; color: #413427; background: #ffffff; max-width: 700px; margin: 32px auto; line-height: 1.55; font-size: 13px; }
h1 { font-size: 20px; margin-bottom: 2px; }
.meta { color: #8d806e; font-size: 11px; margin-bottom: 24px; }
.turn { margin-bottom: 18px; page-break-inside: avoid; }
.role { font-family: -apple-system, sans-serif; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #bd7a2d; margin-bottom: 4px; }
.turn.user .role { color: #6b5c4a; }
.text { white-space: pre-wrap; }
</style></head><body>
<h1>${escapeHTML(title)}</h1>
<div class="meta">Exported from Mokun — ${escapeHTML(safeDate(now))}</div>
${body}
</body></html>`;
}

/** Sanitize a suggested title into a filename stem. */
export function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[/\\:?%*|"<>]/g, "-").trim();
  return cleaned.length === 0 ? "mokun-chat" : cleaned;
}
