/**
 * Session-export command: prefers the runtime `exportSession` IPC, falls back
 * to a local transcript build, then saves via the webview/OS save path. Split
 * out of `use-app-commands.ts` to keep the container thin.
 *
 * PDF matches Swift `ChatExporter.exportPDF`: fetch/build HTML, then native
 * HTML→PDF save (or browser print fallback when the native shell is absent).
 */

import type { ChatStore } from "../application/chat-store.js";
import {
  buildSessionHtml,
  buildSessionMarkdown,
  sanitizeFilename,
  suggestedSessionTitle
} from "../domain/session-export.js";
import { saveTextFile, type SaveOutcome } from "../infrastructure/export/download-file.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

export type ExportFormat = "markdown" | "html" | "json" | "pdf";

export interface ExportSessionResult {
  ok: boolean;
  filename?: string;
  error?: string;
}

const TEXT_FORMATS = {
  markdown: { extension: "md", mime: "text/markdown" },
  html: { extension: "html", mime: "text/html" },
  json: { extension: "json", mime: "application/json" }
} as const;

function finish(outcome: SaveOutcome, filename: string): ExportSessionResult {
  if (outcome === "saved") return { ok: true, filename };
  if (outcome === "cancelled") return { ok: false };
  return { ok: false, error: uiText("app.errors.saveUnavailable") };
}

async function resolveHtmlContent(
  chatStore: ChatStore,
  messages: readonly unknown[],
  title: string
): Promise<{ content: string; filename: string }> {
  const outcome = await chatStore.executeRaw("exportSession", { format: "html" });
  if (
    outcome.kind === "ok" &&
    isRecord(outcome.result) &&
    outcome.result.success === true &&
    typeof outcome.result.content === "string"
  ) {
    const filename =
      typeof outcome.result.filename === "string" && outcome.result.filename.length > 0
        ? outcome.result.filename.replace(/\.html?$/i, ".pdf")
        : `${sanitizeFilename(title)}.pdf`;
    // Runtime may return *.html — PDF export always suggests .pdf.
    const pdfName = filename.toLowerCase().endsWith(".pdf")
      ? filename
      : `${sanitizeFilename(title)}.pdf`;
    return { content: outcome.result.content, filename: pdfName };
  }
  return {
    content: buildSessionHtml(messages, { title, now: Date.now() }),
    filename: `${sanitizeFilename(title)}.pdf`
  };
}

async function savePdf(html: string, filename: string): Promise<SaveOutcome> {
  const { isTauriRuntime } = await import("../infrastructure/tauri/tauri-transport.js");
  if (isTauriRuntime()) {
    const { savePdfFileNative } = await import("../infrastructure/tauri/desktop-bridge.js");
    try {
      const native = await savePdfFileNative({ defaultFilename: filename, html });
      if (native === "cancelled") return "cancelled";
      return "saved";
    } catch {
      // Fall through to browser print when the native command is unavailable.
    }
  }
  // Browser/dev: open a print window so the user can "Save as PDF".
  if (typeof window === "undefined" || typeof document === "undefined") {
    return "unavailable";
  }
  try {
    const frame = window.open("", "_blank");
    if (!frame) return "unavailable";
    frame.document.open();
    frame.document.write(html);
    frame.document.close();
    frame.focus();
    frame.print();
    return "saved";
  } catch {
    return "unavailable";
  }
}

export async function exportSessionCommand(
  chatStore: ChatStore,
  messages: readonly unknown[],
  format: ExportFormat
): Promise<ExportSessionResult> {
  const title = suggestedSessionTitle(messages);

  if (format === "pdf") {
    const { content, filename } = await resolveHtmlContent(chatStore, messages, title);
    const saved = await savePdf(content, filename);
    return finish(saved, filename);
  }

  const { extension, mime: defaultMime } = TEXT_FORMATS[format];

  const outcome = await chatStore.executeRaw("exportSession", { format });
  if (
    outcome.kind === "ok" &&
    isRecord(outcome.result) &&
    outcome.result.success === true &&
    typeof outcome.result.content === "string"
  ) {
    const filename =
      typeof outcome.result.filename === "string" && outcome.result.filename.length > 0
        ? outcome.result.filename
        : `${sanitizeFilename(title)}.${extension}`;
    const mimeType =
      typeof outcome.result.mimeType === "string" ? outcome.result.mimeType : defaultMime;
    const saved = await saveTextFile({
      filename,
      content: outcome.result.content,
      mimeType
    });
    return finish(saved, filename);
  }

  // The archive envelope exists only in the runtime; there is no local rebuild.
  if (format === "json") return { ok: false, error: uiText("app.errors.exportFailed") };

  const now = Date.now();
  const content =
    format === "html"
      ? buildSessionHtml(messages, { title, now })
      : buildSessionMarkdown(messages, { title, now });
  const filename = `${sanitizeFilename(title)}.${extension}`;
  const saved = await saveTextFile({ filename, content, mimeType: defaultMime });
  return finish(saved, filename);
}
