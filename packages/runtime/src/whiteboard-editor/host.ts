/**
 * The host contract: everything the editor needs from where it runs. The
 * editor core is identical in the Mac webview, the Tauri app, and a
 * standalone browser file — only the host differs (IPC save vs. file/local
 * storage, "send to Mokun" vs. none, native export vs. download).
 */

import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";

export type SaveResult =
  | { ok: true; revision?: string | undefined }
  | { ok: false; conflict: true; spec: WhiteboardSpec; revision?: string | undefined }
  | { ok: false; conflict?: false; error: string };

export interface ExportFile {
  name: string;
  mime: string;
  /** Base64 for binary formats, plain text for html/json. */
  data: string;
  encoding: "base64" | "utf8";
}

export interface WhiteboardHost {
  kind: "mokun" | "standalone" | "preview";
  /** Short label for the save indicator ("Saved to Mokun", "Saved in this file"). */
  savedLabel: string;
  canSendToChat: boolean;
  save(spec: WhiteboardSpec, baseRevision: string | undefined): SaveResult | Promise<SaveResult>;
  /** Current saved board — pulled after an external-change notification. */
  load?(): Promise<{ spec: WhiteboardSpec; revision?: string | undefined } | null>;
  sendToChat?(text: string): Promise<boolean>;
  exportFile(
    file: ExportFile
  ): { ok: boolean; message?: string } | Promise<{ ok: boolean; message?: string }>;
  /**
   * Standalone HTML with the editor inside. Hosts without the bundle text
   * (Tauri imports the modules) build it server-side.
   */
  exportEditableHtml?(spec: WhiteboardSpec): Promise<{ ok: boolean; message?: string }>;
  openExternal?(url: string): void;
  /**
   * Picture of a design page element (`page` is `<chatId>/artifacts/<folder>/<page>.html`)
   * as a URL the board may paint (a `data:` or runtime URL); null when it cannot
   * be rendered. Pages are references — only the host can show one.
   */
  pageThumbnail?(page: string, device: string | undefined): Promise<string | null>;
  /** The design pages changed on disk (a page was written): the board fetches their pictures again. Returns an unsubscribe. */
  onPagesChanged?(listener: () => void): () => void;
  /**
   * The user went into a page element (double-click) and the host shows the
   * live page over the board: `rect` is the tile's on-screen rect in the
   * editor document's client coordinates, so the page can grow out of it.
   * The board stays mounted underneath.
   */
  focusPage?(
    page: string,
    device: string | undefined,
    rect: { x: number; y: number; width: number; height: number }
  ): void;
  /** The user keeps a page element's page off the board (it stays in the design). */
  hidePage?(page: string): void;
  /** The host's words for the menu item `hidePage` adds (the editor's own are English). */
  hidePageLabel?: string | undefined;
  /** External change feed (agent wrote the board). Returns an unsubscribe. */
  onExternalChange?(listener: () => void): () => void;
  /** Extra host UI (standalone: connect-to-file, download). */
  toolbarActions?(): Array<{
    id: string;
    label: string;
    icon: string;
    run(): void | Promise<void>;
  }>;
}

export interface EditorTheme {
  /** #rrggbb accent for selection and primary buttons. */
  accent?: string;
  /** Force a scheme; default follows prefers-color-scheme. */
  scheme?: "light" | "dark";
}
