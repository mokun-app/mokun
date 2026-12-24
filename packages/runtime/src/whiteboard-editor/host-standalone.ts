/**
 * Standalone host: the board runs as a plain HTML file in any browser, no
 * Mokun needed. Autosave always keeps a copy in this browser; in Chrome/Edge
 * one click links the file itself (File System Access API) and every autosave
 * rewrites it. Everywhere else, "Download HTML" hands out the updated file.
 * The browser copy remembers which file content it started from, so opening
 * the file again merges three-way (the file may have been rewritten by Mokun)
 * instead of letting the newer timestamp silently drop one side.
 */

import { buildWhiteboardDocument } from "../whiteboard/whiteboard-document.js";
import { mergeWhiteboard3 } from "../whiteboard/whiteboard-merge3.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { inlineBundle } from "./export.js";
import type { ExportFile, SaveResult, WhiteboardHost } from "./host.js";
import { base64ToBytes } from "./pdf.js";

/**
 * How long a download's object URL stays valid: the browser starts the save after `click()`
 * returns, and a revoked URL would cancel it.
 * @provenance design
 */
const DOWNLOAD_URL_LIFETIME_MS = 10_000;

interface WritableHandle {
  name: string;
  createWritable(): Promise<{ write(data: Blob | string): Promise<void>; close(): Promise<void> }>;
  queryPermission?(options: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission?(options: { mode: "readwrite" }): Promise<PermissionState>;
}

type PickerWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<WritableHandle>;
};

const DB_NAME = "mokun-whiteboard";

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("handles");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function storedHandle(boardId: string): Promise<WritableHandle | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const request = db.transaction("handles").objectStore("handles").get(boardId);
    request.onsuccess = () => resolve((request.result as WritableHandle | undefined) ?? null);
    request.onerror = () => resolve(null);
  });
}

async function storeHandle(boardId: string, handle: WritableHandle): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction("handles", "readwrite");
    tx.objectStore("handles").put(handle, boardId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

function download(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

/** The browser copy of a board: the edited spec and the file content it started from. */
export interface LocalCopy {
  spec: WhiteboardSpec;
  /** Absent in copies written before bases were kept (or when storage had no room for it). */
  base?: WhiteboardSpec;
}

/** Nothing of the board's content — the base for a copy that never recorded one. */
function emptyLike(spec: WhiteboardSpec): WhiteboardSpec {
  const {
    elements: _elements,
    connectors: _connectors,
    comments: _comments,
    votes: _votes,
    reactions: _reactions,
    ...rest
  } = spec;
  return { ...rest, frames: [], tweaks: [] };
}

/**
 * What the page opens with: the file merged with this browser's copy (the
 * copy's edits win real conflicts). A copy without a base merges against an
 * empty board — both sides' items survive; nothing is dropped by a clock.
 */
export function reconcileLocalCopy(
  file: WhiteboardSpec,
  local: LocalCopy | undefined
): WhiteboardSpec {
  if (!local) return file;
  return mergeWhiteboard3(local.base ?? emptyLike(file), local.spec, file).spec;
}

/**
 * Local-storage key for a file that carries no board id: the file's own
 * location, hashed (FNV-1a) — two such files never share a key.
 */
export function fileBoardKey(location: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let index = 0; index < location.length; index++) {
    const code = location.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
  }
  return `board-file-${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`;
}

function fileName(): string {
  const last = decodeURIComponent(location.pathname.split("/").pop() ?? "");
  return /\.html?$/i.test(last) ? last : "whiteboard.html";
}

export class StandaloneHost implements WhiteboardHost {
  readonly kind = "standalone" as const;
  readonly canSendToChat = false;
  private handle: WritableHandle | null = null;
  private handleNeedsPermission = false;
  private lastSpec: WhiteboardSpec;
  /** Browser storage refused the copy (private mode, full): say so. */
  private storageFailed = false;

  /** `fileSpec`: the board embedded in the file this page was opened from. */
  constructor(
    private readonly boardId: string,
    private fileSpec: WhiteboardSpec
  ) {
    this.lastSpec = fileSpec;
  }

  private get storageKey(): string {
    return `mokun-whiteboard:${this.boardId}`;
  }

  get savedLabel(): string {
    if (this.handle && !this.handleNeedsPermission) return `Saved to ${this.handle.name}`;
    return this.storageFailed ? "Not stored — download to keep" : "Saved in this browser";
  }

  /** The board to open: the file, merged with this browser's copy of it. */
  restore(): WhiteboardSpec {
    let local: LocalCopy | undefined;
    try {
      const raw = localStorage.getItem(this.storageKey);
      const parsed = raw ? (JSON.parse(raw) as { spec?: unknown; base?: unknown }) : undefined;
      if (parsed?.spec) {
        const spec = normalizeWhiteboardSpec(parsed.spec).spec;
        const base =
          parsed.base === "same"
            ? spec
            : parsed.base
              ? normalizeWhiteboardSpec(parsed.base).spec
              : undefined;
        local = { spec, ...(base ? { base } : {}) };
      }
    } catch {
      // Storage blocked or the copy is damaged: open the file as it is.
      local = undefined;
    }
    this.lastSpec = reconcileLocalCopy(this.fileSpec, local);
    return this.lastSpec;
  }

  async resumeLinkedFile(): Promise<void> {
    if (!("showSaveFilePicker" in window)) return;
    const handle = await storedHandle(this.boardId);
    if (!handle) return;
    this.handle = handle;
    const state = await handle.queryPermission?.({ mode: "readwrite" });
    this.handleNeedsPermission = state !== "granted";
  }

  private documentFor(spec: WhiteboardSpec, savedAt: string): string {
    const bundle = inlineBundle();
    return buildWhiteboardDocument(spec, {
      boardId: this.boardId,
      savedAt,
      ...(bundle ? { bundle } : {})
    });
  }

  async save(spec: WhiteboardSpec): Promise<SaveResult> {
    const savedAt = new Date().toISOString();
    this.lastSpec = spec;
    let fileError: string | undefined;
    if (this.handle && !this.handleNeedsPermission) {
      try {
        const writable = await this.handle.createWritable();
        await writable.write(new Blob([this.documentFor(spec, savedAt)], { type: "text/html" }));
        await writable.close();
        this.fileSpec = spec;
      } catch (error) {
        this.handleNeedsPermission = true;
        fileError = error instanceof Error ? error.message : "file write failed";
      }
    }
    this.storeCopy(savedAt, spec);
    return fileError ? { ok: false, error: fileError } : { ok: true, revision: savedAt };
  }

  /**
   * The browser copy with its base (`"same"`: the file holds this very spec);
   * without the base when storage has no room for both.
   */
  private storeCopy(savedAt: string, spec: WhiteboardSpec): void {
    const payloads =
      this.fileSpec === spec
        ? [{ savedAt, spec, base: "same" }]
        : [
            { savedAt, spec, base: this.fileSpec },
            { savedAt, spec }
          ];
    for (const payload of payloads) {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify(payload));
        this.storageFailed = false;
        return;
      } catch {
        // Storage full or blocked (private mode): try smaller, then rely on the file link / download.
        this.storageFailed = true;
      }
    }
  }

  exportFile(file: ExportFile): { ok: boolean; message?: string } {
    const blob =
      file.encoding === "base64"
        ? new Blob([base64ToBytes(file.data) as BlobPart], { type: file.mime })
        : new Blob([file.data], { type: file.mime });
    download(file.name, blob);
    return { ok: true, message: `Downloaded ${file.name}` };
  }

  toolbarActions(): Array<{
    id: string;
    label: string;
    icon: string;
    run(): void | Promise<void>;
  }> {
    const actions: Array<{
      id: string;
      label: string;
      icon: string;
      run(): void | Promise<void>;
    }> = [];
    const picker = (window as PickerWindow).showSaveFilePicker;
    if (picker && (!this.handle || this.handleNeedsPermission)) {
      actions.push({
        id: "link-file",
        label: this.handle
          ? `Resume autosave to ${this.handle.name}`
          : "Autosave into this HTML file",
        icon: "save",
        run: async () => {
          try {
            if (this.handle && this.handleNeedsPermission) {
              const state = await this.handle.requestPermission?.({ mode: "readwrite" });
              this.handleNeedsPermission = state !== "granted";
            } else {
              this.handle = await picker({
                suggestedName: fileName(),
                types: [{ description: "Whiteboard", accept: { "text/html": [".html"] } }]
              });
              this.handleNeedsPermission = false;
              await storeHandle(this.boardId, this.handle);
            }
            await this.save(this.lastSpec);
          } catch {
            // Picker dismissed: keep saving in this browser.
            return;
          }
        }
      });
    }
    actions.push({
      id: "download",
      label: "Download this board as HTML",
      icon: "download",
      run: () => {
        download(
          fileName(),
          new Blob([this.documentFor(this.lastSpec, new Date().toISOString())], {
            type: "text/html"
          })
        );
      }
    });
    return actions;
  }
}

/** Read-only host for artifact previews inside Mokun: pan, zoom, look. */
export class PreviewHost implements WhiteboardHost {
  readonly kind = "preview" as const;
  readonly savedLabel = "View only";
  readonly canSendToChat = false;

  save(): SaveResult {
    return { ok: true };
  }

  exportFile(): { ok: boolean; message?: string } {
    return { ok: false, message: "Open the board in the canvas to export it" };
  }
}
