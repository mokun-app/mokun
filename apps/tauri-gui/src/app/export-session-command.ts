/**
 * Session-export command: the runtime's `exportSession` builds and redacts the
 * transcript; this saves it through the webview/OS save path. A runtime refusal
 * is reported as is, never rebuilt locally.
 *
 * PDF matches Swift `ChatExporter.exportPDF`: fetch the HTML, then native
 * HTML→PDF save (or browser print when the native shell is absent).
 */

import type { ChatStore } from "../application/chat-store.js";
import { saveTextFile, type SaveOutcome } from "../infrastructure/export/download-file.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

export type ExportFormat = "markdown" | "html" | "json" | "pdf";

export interface ExportSessionResult {
  ok: boolean;
  filename?: string;
  error?: string;
}

interface RuntimeExport {
  content: string;
  filename: string;
  mimeType: string;
}

function finish(outcome: SaveOutcome, filename: string): ExportSessionResult {
  if (outcome === "saved") return { ok: true, filename };
  if (outcome === "cancelled") return { ok: false };
  return { ok: false, error: uiText("app.errors.saveUnavailable") };
}

async function fetchExport(
  chatStore: ChatStore,
  format: Exclude<ExportFormat, "pdf">
): Promise<RuntimeExport | { error: string }> {
  const outcome = await chatStore.command("exportSession", { format });
  if (outcome.kind === "refused") {
    return { error: outcome.reason || uiText("app.errors.exportFailed") };
  }
  const result = isRecord(outcome.result) ? outcome.result : {};
  const { content, filename, mimeType } = result;
  if (typeof content !== "string" || typeof filename !== "string" || typeof mimeType !== "string") {
    return { error: uiText("app.errors.exportFailed") };
  }
  return { content, filename, mimeType };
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
  format: ExportFormat
): Promise<ExportSessionResult> {
  const exported = await fetchExport(chatStore, format === "pdf" ? "html" : format);
  if ("error" in exported) return { ok: false, error: exported.error };
  if (format === "pdf") {
    const filename = exported.filename.replace(/\.html$/i, ".pdf");
    return finish(await savePdf(exported.content, filename), filename);
  }
  return finish(await saveTextFile(exported), exported.filename);
}
