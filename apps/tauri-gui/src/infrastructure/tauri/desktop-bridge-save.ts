/** Native save dialogs for user-authored exports (text, binary, PDF). */

import { invoke } from "@tauri-apps/api/core";

export interface SaveTextRequest {
  defaultFilename: string;
  content: string;
  /** Optional window title for the native save dialog. */
  title?: string;
}

/**
 * Native save dialog + write (transcript export). The destination is
 * user-authored in the OS dialog; `cancelled` means the dialog was dismissed.
 */
export async function saveTextFileNative(request: SaveTextRequest): Promise<"saved" | "cancelled"> {
  const extension = request.defaultFilename.split(".").pop() ?? "txt";
  const path = await invoke<string | null>("save_text_file", {
    options: {
      defaultFilename: request.defaultFilename,
      ...(request.title ? { title: request.title } : {}),
      extensions: [extension]
    },
    content: request.content
  });
  return path === null ? "cancelled" : "saved";
}

export interface SaveBinaryRequest {
  defaultFilename: string;
  bytes: Uint8Array;
  title?: string;
}

/**
 * Native save dialog + write for binary exports (a diagram PNG): the
 * counterpart of `saveTextFileNative`. The bytes cross the IPC as a number
 * array; the destination is user-authored in the OS dialog.
 */
export async function saveBinaryFileNative(
  request: SaveBinaryRequest
): Promise<"saved" | "cancelled"> {
  const extension = request.defaultFilename.split(".").pop() ?? "bin";
  const path = await invoke<string | null>("save_binary_file", {
    options: {
      defaultFilename: request.defaultFilename,
      ...(request.title ? { title: request.title } : {}),
      extensions: [extension]
    },
    bytes: Array.from(request.bytes)
  });
  return path === null ? "cancelled" : "saved";
}

export interface SavePdfRequest {
  defaultFilename: string;
  /** Print-friendly HTML (Swift exports HTML then WKWebView→PDF). */
  html: string;
  title?: string;
}

/**
 * Native PDF save (Swift `ChatExporter.exportPDF`). Rust strips HTML to text
 * and writes a Helvetica PDF; the destination is user-authored in the dialog.
 */
export async function savePdfFileNative(request: SavePdfRequest): Promise<"saved" | "cancelled"> {
  const path = await invoke<string | null>("save_pdf_file", {
    options: {
      defaultFilename: request.defaultFilename,
      ...(request.title ? { title: request.title } : {})
    },
    html: request.html
  });
  return path === null ? "cancelled" : "saved";
}
