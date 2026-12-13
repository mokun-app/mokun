/**
 * Webview file-save helper: hands text content to the browser/webview download
 * pipeline via a revoked blob URL. A native save dialog is a later slice (the
 * Tauri dialog plugin is not registered); this works in the desktop webview and
 * in browser dev, and reports `false` where the DOM APIs are unavailable.
 */

export interface DownloadRequest {
  filename: string;
  content: string;
  mimeType: string;
}

export type SaveOutcome = "saved" | "cancelled" | "unavailable";

export function downloadTextFile({ filename, content, mimeType }: DownloadRequest): boolean {
  return downloadBlob(filename, new Blob([content], { type: mimeType }));
}

function downloadBlob(filename: string, blob: Blob): boolean {
  if (
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function" ||
    typeof document === "undefined"
  ) {
    return false;
  }
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return true;
  } catch {
    return false;
  } finally {
    if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
  }
}

interface SaveFileHandle {
  createWritable: () => Promise<{
    write: (data: string | Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

type SaveFilePicker = (options: {
  suggestedName: string;
  types: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<SaveFileHandle>;

/**
 * Save exported text. Native desktop runtime: the OS save dialog through the
 * Rust `save_text_file` owner (Swift `presentSave` parity). Browser dev:
 * prefers the File System Access API (a real OS save dialog on
 * Chromium-based webviews, e.g. Windows WebView2); falls back to the blob
 * anchor elsewhere. A user cancel never falls back (that would double-prompt).
 */
export async function saveTextFile(request: DownloadRequest): Promise<SaveOutcome> {
  const { isTauriRuntime } = await import("../tauri/tauri-transport.js");
  if (isTauriRuntime()) {
    const { saveTextFileNative } = await import("../tauri/desktop-bridge.js");
    try {
      const native = await saveTextFileNative({
        defaultFilename: request.filename,
        content: request.content
      });
      if (native === "cancelled") return "cancelled";
      // `saved` from the native dialog is final.
      return "saved";
    } catch {
      // Native dialog failure (e.g. plugin unavailable) falls through to the
      // webview paths so an export is never lost.
    }
  }
  const picked = await pickAndWrite(request.filename, request.mimeType, request.content);
  if (picked !== "unavailable") return picked;
  return downloadTextFile(request) ? "saved" : "unavailable";
}

/**
 * Save binary content (a PNG export). Same order as `saveTextFile`: the native
 * save dialog in the desktop runtime (a failure falls through), then the File
 * System Access picker, then the blob anchor.
 */
export async function saveBlobFile(filename: string, blob: Blob): Promise<SaveOutcome> {
  const { isTauriRuntime } = await import("../tauri/tauri-transport.js");
  if (isTauriRuntime()) {
    const { saveBinaryFileNative } = await import("../tauri/desktop-bridge.js");
    try {
      const native = await saveBinaryFileNative({
        defaultFilename: filename,
        bytes: new Uint8Array(await blob.arrayBuffer())
      });
      return native === "cancelled" ? "cancelled" : "saved";
    } catch {
      // Native dialog failure falls through to the webview paths.
    }
  }
  const picked = await pickAndWrite(filename, blob.type || "application/octet-stream", blob);
  if (picked !== "unavailable") return picked;
  return downloadBlob(filename, blob) ? "saved" : "unavailable";
}

/** The picker path; "unavailable" means: absent, or failed for a reason other than a cancel. */
async function pickAndWrite(
  filename: string,
  mimeType: string,
  data: string | Blob
): Promise<SaveOutcome> {
  const picker = (globalThis as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker;
  if (typeof picker !== "function") return "unavailable";
  try {
    const extension = filename.split(".").pop() ?? "txt";
    const handle = await picker({
      suggestedName: filename,
      types: [{ description: mimeType, accept: { [mimeType]: [`.${extension}`] } }]
    });
    const writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
    return "saved";
  } catch (error) {
    const aborted =
      typeof DOMException !== "undefined" &&
      error instanceof DOMException &&
      error.name === "AbortError";
    return aborted ? "cancelled" : "unavailable";
  }
}
