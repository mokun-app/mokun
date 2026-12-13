/**
 * Native half of "Share my setup" (`src-tauri/src/setup_share.rs`): the save
 * dialog writes the export, a picker grant feeds the preview, and the
 * preview's fresh one-shot grant feeds the import. The renderer never sees a
 * path; results are the runtime's `exportSetupBundle` / `previewSetupBundle` /
 * `importSetupBundle` payloads.
 */

import { invoke } from "@tauri-apps/api/core";

import type { SetupSelection } from "../../domain/setup-share.js";
import { uiText } from "../../i18n/ui-text.js";
import { pickFile } from "./desktop-bridge.js";

type Decisions = Record<string, "include" | "exclude">;

/** The commands return the runtime's IPC envelope: its error throws, its result is returned. */
export async function resultOf(command: string, args: Record<string, unknown>): Promise<unknown> {
  const envelope = await invoke<{ result?: unknown; error?: { message?: unknown } } | null>(
    command,
    args
  );
  if (envelope?.error) {
    throw new Error(
      typeof envelope.error.message === "string" ? envelope.error.message : `${command} failed`
    );
  }
  return envelope?.result ?? null;
}

export function exportSetupBundleToSaveDialog(
  connectionId: string,
  selection: SetupSelection,
  decisions: Decisions
): Promise<unknown> {
  return resultOf("export_setup_bundle_to_save_dialog", {
    connectionId,
    selection,
    decisions,
    defaultFilename: "my-mokun-setup.mokun-setup",
    title: uiText("app.pickers.exportSetup"),
    filterName: uiText("app.pickers.setupFilter")
  });
}

/** Picker → preview. Null when the user cancelled the picker. */
export async function pickAndPreviewSetupBundle(connectionId: string): Promise<unknown> {
  const picked = await pickFile({
    title: uiText("app.pickers.importSetup"),
    extensions: ["mokun-setup", "zip"],
    purpose: "open"
  });
  if (!picked?.grantId) return null;
  return resultOf("preview_setup_bundle_from_grant", { connectionId, grantId: picked.grantId });
}

export function importSetupBundleFromGrant(
  connectionId: string,
  grantId: string,
  expectedDigest: string,
  skip: string[],
  replace: string[]
): Promise<unknown> {
  return resultOf("import_setup_bundle_from_grant", {
    connectionId,
    grantId,
    expectedDigest,
    skip,
    replace
  });
}
