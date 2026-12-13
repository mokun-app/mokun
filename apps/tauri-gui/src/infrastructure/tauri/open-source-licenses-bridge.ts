/**
 * The license texts staged beside the runtime, read by Rust in line-aligned
 * pages (`open_source_licenses.rs`); the renderer never holds the whole,
 * multi-megabyte list.
 */

import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./tauri-transport.js";

export interface LicensesInfo {
  available: boolean;
  chunks: number;
}

export interface LicenseHit {
  chunk: number;
  preview: string;
}

const NONE: LicensesInfo = { available: false, chunks: 0 };

export async function licensesInfo(): Promise<LicensesInfo> {
  return isTauriRuntime() ? invoke<LicensesInfo>("open_source_licenses_info") : NONE;
}

export function licensesPage(index: number): Promise<string> {
  return invoke<string>("open_source_licenses_chunk", { index });
}

export function searchLicenses(query: string): Promise<LicenseHit[]> {
  return invoke<LicenseHit[]>("open_source_licenses_search", { query });
}
