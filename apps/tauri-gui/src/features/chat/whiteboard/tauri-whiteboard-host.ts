/**
 * Tauri host for the shared whiteboard editor core
 * (`packages/runtime/src/whiteboard-editor`). Everything goes through the
 * generic runtime action path (`execute_runtime_action` → `/api/action`), so
 * no native command is added: load / save (revision-checked) / export next to
 * the board, send comments to the chat, reveal an export. Tauri has no file
 * watcher, so external changes (Mokun wrote the board) are found by a cheap
 * revision poll while the board is open.
 */

import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import {
  normalizeWhiteboardSpec,
  type ExportFile,
  type SaveResult,
  type WhiteboardHost,
  type WhiteboardSpec
} from "@mokun/runtime/whiteboard-editor";
import { uiText } from "../../../i18n/ui-text.js";

export interface WhiteboardHostDeps {
  execute(method: string, params: Record<string, unknown>): Promise<ExecuteOutcome>;
  sendMessage(text: string): Promise<{ ok: boolean; queued: boolean }>;
  reveal(path: string): Promise<void>;
  openExternal(url: string): Promise<void>;
}

export interface BoardTarget {
  path: string;
  sessionId: string | null;
}

/** What a board of design pages needs from the Design tab (the editor's `page` element hooks). */
export interface BoardPages {
  /** The page (`<chatId>/artifacts/<folder>/<page>.html`) as a URL the board may paint; null when it cannot be rendered. */
  thumbnail(page: string, device: string | undefined): Promise<string | null>;
  /** The design's pages changed; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** The user went into a page element; `rect` is its tile on screen (client coordinates). */
  focus(
    page: string,
    device: string | undefined,
    rect: { x: number; y: number; width: number; height: number }
  ): void;
  /** The user keeps a page element's page off the board. */
  hide(page: string): void;
}

type Result = Record<string, unknown>;

function resultOf(outcome: ExecuteOutcome): Result {
  if (outcome.kind !== "ok") return { success: false, error: outcome.message };
  return outcome.result && typeof outcome.result === "object"
    ? (outcome.result as Result)
    : { success: false };
}

export const WHITEBOARD_POLL_MS = 2500;

export class TauriWhiteboardHost implements WhiteboardHost {
  readonly kind = "mokun" as const;
  readonly savedLabel = uiText("chat.whiteboard.saved");
  readonly canSendToChat = true;
  private revision: string | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  pageThumbnail?: NonNullable<WhiteboardHost["pageThumbnail"]>;
  onPagesChanged?: NonNullable<WhiteboardHost["onPagesChanged"]>;
  focusPage?: NonNullable<WhiteboardHost["focusPage"]>;
  hidePage?: NonNullable<WhiteboardHost["hidePage"]>;
  hidePageLabel?: string;
  /** The last save did not reach the board's file: the editor still holds the change. */
  refused = false;
  private readonly saveListeners = new Set<() => void>();

  /** Told after every save's outcome. */
  onSaveSettled(listener: () => void): () => void {
    this.saveListeners.add(listener);
    return () => this.saveListeners.delete(listener);
  }

  private settleSave(result: SaveResult): SaveResult {
    this.refused = !result.ok;
    for (const listener of [...this.saveListeners]) listener();
    return result;
  }

  constructor(
    private readonly deps: WhiteboardHostDeps,
    private readonly target: BoardTarget,
    revision: string | undefined,
    private readonly pollMs = WHITEBOARD_POLL_MS,
    pages?: BoardPages
  ) {
    this.revision = revision;
    if (pages) {
      this.pageThumbnail = (page, device) => pages.thumbnail(page, device);
      this.onPagesChanged = (listener) => pages.subscribe(listener);
      this.focusPage = (page, device, rect) => pages.focus(page, device, rect);
      this.hidePage = (page) => pages.hide(page);
      this.hidePageLabel = uiText("design.board.hide");
    }
  }

  private params(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      path: this.target.path,
      ...(this.target.sessionId ? { sessionId: this.target.sessionId } : {}),
      ...extra
    };
  }

  async save(spec: WhiteboardSpec, baseRevision: string | undefined): Promise<SaveResult> {
    return this.settleSave(await this.write(spec, baseRevision));
  }

  private async write(spec: WhiteboardSpec, baseRevision: string | undefined): Promise<SaveResult> {
    const result = resultOf(
      await this.deps.execute(
        "saveWhiteboard",
        this.params({ spec, ...(baseRevision ? { baseRevision } : {}) })
      )
    );
    const revision = typeof result.revision === "string" ? result.revision : undefined;
    if (result.success === true) {
      this.revision = revision;
      return { ok: true, revision };
    }
    if (result.conflict === true && result.spec) {
      this.revision = revision;
      return {
        ok: false,
        conflict: true,
        spec: normalizeWhiteboardSpec(result.spec).spec,
        revision
      };
    }
    return {
      ok: false,
      error: typeof result.error === "string" ? result.error : uiText("chat.whiteboard.saveFailed")
    };
  }

  async load(): Promise<{ spec: WhiteboardSpec; revision?: string } | null> {
    const result = resultOf(await this.deps.execute("loadWhiteboard", this.params()));
    if (result.success !== true || !result.spec) return null;
    const revision = typeof result.revision === "string" ? result.revision : undefined;
    this.revision = revision;
    return { spec: normalizeWhiteboardSpec(result.spec).spec, ...(revision ? { revision } : {}) };
  }

  async sendToChat(text: string): Promise<boolean> {
    const sent = await this.deps.sendMessage(text);
    return sent.ok || sent.queued;
  }

  private async writeExport(
    params: Record<string, unknown>
  ): Promise<{ ok: boolean; message?: string }> {
    const result = resultOf(await this.deps.execute("exportWhiteboard", this.params(params)));
    if (result.success !== true || typeof result.path !== "string") {
      return {
        ok: false,
        message:
          typeof result.error === "string" ? result.error : uiText("chat.whiteboard.exportFailed")
      };
    }
    await this.deps.reveal(result.path).catch(() => undefined);
    return {
      ok: true,
      message: uiText("chat.whiteboard.exported", {
        name: result.path.split("/").pop() ?? "export"
      })
    };
  }

  exportFile(file: ExportFile): Promise<{ ok: boolean; message?: string }> {
    return this.writeExport({ name: file.name, data: file.data, encoding: file.encoding });
  }

  exportEditableHtml(spec: WhiteboardSpec): Promise<{ ok: boolean; message?: string }> {
    return this.writeExport({ format: "html", spec });
  }

  openExternal(url: string): void {
    void this.deps.openExternal(url).catch(() => undefined);
  }

  /** Revision poll — the runtime answers `{unchanged:true}` when nothing moved. */
  onExternalChange(listener: () => void): () => void {
    this.stop();
    this.timer = setInterval(() => {
      void this.deps
        .execute(
          "loadWhiteboard",
          this.params(this.revision ? { ifRevisionNot: this.revision } : {})
        )
        .then((outcome) => {
          const result = resultOf(outcome);
          if (result.success === true && result.unchanged !== true) listener();
        });
    }, this.pollMs);
    return () => this.stop();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
