/**
 * Whiteboard editor core — one implementation for every host. Tauri imports
 * this module and mounts it with its own host; the Mac app and standalone
 * files load the bundled entry (`entry.ts`).
 */

export { mountWhiteboardEditor, type MountOptions, type WhiteboardEditorHandle } from "./editor.js";
export type { EditorTheme, ExportFile, SaveResult, WhiteboardHost } from "./host.js";
export { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
export type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
