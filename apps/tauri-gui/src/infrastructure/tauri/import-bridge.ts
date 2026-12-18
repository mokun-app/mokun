/**
 * Native half of "bring what other assistants know"
 * (`src-tauri/src/import_assistants.rs`): the picker opens in Rust, the picked
 * paths stay there and `previewImport {paths}` is forwarded from there — the
 * generic transport refuses a renderer-named `paths`. The renderer gets the
 * runtime's preview only. The pasted-text preview goes through the normal transport.
 */

import { invoke } from "@tauri-apps/api/core";
import { uiText } from "../../i18n/ui-text.js";
import { resultOf } from "./setup-share-bridge.js";

export type ImportPickKind = "files" | "folder";

/**
 * Picker → `previewImport`; `add` previews the files granted earlier in the flow
 * together with the new pick. The result carries `cancelled: true` when the user closed the picker.
 */
export function previewImportFromPicker(
  connectionId: string,
  kind: ImportPickKind,
  add: boolean
): Promise<unknown> {
  return resultOf("preview_import_from_picker", {
    connectionId,
    kind,
    add,
    sort: true,
    title: uiText("app.pickers.importAssistant"),
    filterName: uiText("app.pickers.assistantExportFilter")
  });
}

/**
 * What the user last dropped on the window → `previewImport`, as the picker's result would be.
 * `unsupported: true` in the result: nothing dropped was a `.zip`, a `.json` file or a folder.
 */
export function previewImportFromDrop(connectionId: string, add: boolean): Promise<unknown> {
  return resultOf("preview_import_from_drop", { connectionId, add, sort: true });
}

/** Drops the paths granted for the flow that just ended. */
export async function forgetImportPaths(): Promise<void> {
  await invoke("forget_import_paths");
}
