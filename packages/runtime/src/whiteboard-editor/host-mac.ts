/**
 * Mac host: the editor page runs in Mokun's WKWebView; Swift answers over the
 * `mokunWhiteboardHost` message channel (save/load through the runtime IPC,
 * send to chat, export next to the board). Replies come back through
 * `window.mokunWhiteboardHostReply(id, result)`, change notices through
 * `window.mokunWhiteboardHostNotify()`. Before Swift takes the web view down it
 * awaits `window.mokunWhiteboardHostFlush()`.
 */

import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import type { ExportFile, SaveResult, WhiteboardHost } from "./host.js";

interface MessageChannel {
  postMessage(message: unknown): void;
}

type BridgeWindow = Window & {
  webkit?: { messageHandlers?: Record<string, MessageChannel | undefined> };
  mokunWhiteboardHostReply?: (id: string, result: unknown) => void;
  mokunWhiteboardHostNotify?: () => void;
  mokunWhiteboardHostPagesChanged?: () => void;
  mokunWhiteboardLabels?: { hidePage?: string };
};

export const MAC_CHANNEL = "mokunWhiteboardHost";

export function macChannel(): MessageChannel | undefined {
  return (window as BridgeWindow).webkit?.messageHandlers?.[MAC_CHANNEL];
}

export class MacHost implements WhiteboardHost {
  readonly kind = "mokun" as const;
  readonly savedLabel = "Saved to Mokun";
  readonly canSendToChat = true;
  private readonly pending = new Map<string, (result: unknown) => void>();
  private readonly listeners = new Set<() => void>();
  private readonly pageListeners = new Set<() => void>();
  private seq = 0;
  readonly hidePageLabel = (window as BridgeWindow).mokunWhiteboardLabels?.hidePage;

  constructor(private readonly channel: MessageChannel) {
    const bridge = window as BridgeWindow;
    bridge.mokunWhiteboardHostReply = (id, result) => {
      this.pending.get(id)?.(result);
      this.pending.delete(id);
    };
    bridge.mokunWhiteboardHostNotify = () => {
      for (const listener of this.listeners) listener();
    };
    bridge.mokunWhiteboardHostPagesChanged = () => {
      for (const listener of this.pageListeners) listener();
    };
  }

  private request(
    type: string,
    payload: Record<string, unknown> = {}
  ): Promise<Record<string, unknown>> {
    const id = `r${++this.seq}`;
    return new Promise((resolve) => {
      this.pending.set(id, (result) =>
        resolve((result && typeof result === "object" ? result : {}) as Record<string, unknown>)
      );
      this.channel.postMessage(JSON.stringify({ id, type, ...payload }));
    });
  }

  async save(spec: WhiteboardSpec, baseRevision: string | undefined): Promise<SaveResult> {
    const result = await this.request("save", { spec, ...(baseRevision ? { baseRevision } : {}) });
    if (result.success === true)
      return {
        ok: true,
        revision: typeof result.revision === "string" ? result.revision : undefined
      };
    if (result.conflict === true && result.spec) {
      return {
        ok: false,
        conflict: true,
        spec: normalizeWhiteboardSpec(result.spec).spec,
        revision: typeof result.revision === "string" ? result.revision : undefined
      };
    }
    return { ok: false, error: typeof result.error === "string" ? result.error : "save failed" };
  }

  async load(): Promise<{ spec: WhiteboardSpec; revision?: string } | null> {
    const result = await this.request("load");
    if (result.success !== true || !result.spec) return null;
    return {
      spec: normalizeWhiteboardSpec(result.spec).spec,
      ...(typeof result.revision === "string" ? { revision: result.revision } : {})
    };
  }

  async sendToChat(text: string): Promise<boolean> {
    return (await this.request("sendToChat", { text })).success === true;
  }

  async exportFile(file: ExportFile): Promise<{ ok: boolean; message?: string }> {
    const result = await this.request("export", { file });
    return {
      ok: result.success === true,
      message:
        typeof result.message === "string"
          ? result.message
          : result.success === true
            ? `Saved ${file.name}`
            : "Export failed"
    };
  }

  openExternal(url: string): void {
    this.channel.postMessage(JSON.stringify({ id: "", type: "openExternal", url }));
  }

  async pageThumbnail(page: string, device: string | undefined): Promise<string | null> {
    const result = await this.request("pageThumbnail", { page, ...(device ? { device } : {}) });
    return result.success === true && typeof result.url === "string" ? result.url : null;
  }

  onPagesChanged(listener: () => void): () => void {
    this.pageListeners.add(listener);
    return () => this.pageListeners.delete(listener);
  }

  focusPage(
    page: string,
    device: string | undefined,
    rect: { x: number; y: number; width: number; height: number }
  ): void {
    this.channel.postMessage(
      JSON.stringify({ id: "", type: "focusPage", page, ...(device ? { device } : {}), rect })
    );
  }

  hidePage(page: string): void {
    this.channel.postMessage(JSON.stringify({ id: "", type: "hidePage", page }));
  }

  onExternalChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
