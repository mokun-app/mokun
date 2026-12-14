/**
 * Export diagnostics: Rust asks the runtime for the allowlisted bundle, shows
 * the native save dialog and reveals the saved file (`diagnostics_export.rs`).
 */

import { invoke } from "@tauri-apps/api/core";

/** The saved path, or `null` when the save dialog was cancelled. */
export async function exportDiagnostics(): Promise<string | null> {
  return invoke<string | null>("save_diagnostics_export");
}
