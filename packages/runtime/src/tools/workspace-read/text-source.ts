import { open, readFile, stat } from "node:fs/promises";
import * as path from "node:path";

import { decodeDelimitedBytes } from "../run-analysis/run-analysis-delimited-text.js";
import { isBinaryFile } from "./utils.js";

/**
 * Files at or above this size are streamed, never held whole in memory.
 * @provenance cap
 */
export const FAST_PATH_MAX_SIZE = 10 * 1024 * 1024;

/**
 * File text as the reader shows it: UTF-8 exactly as before; bytes that are not
 * valid UTF-8 go through the shared decoder (UTF-16 BOM, windows-1252) the
 * document plane and run_analysis use; otherwise a
 * windows-1252 bank export reads as "Empf\uFFFDnger" / "B\uFFFDrobedarf".
 */
export async function readDisplayText(
  absPath: string
): Promise<{ text: string; encoding?: string }> {
  const bytes = await readFile(absPath);
  const utf8 = bytes.toString("utf8");
  if (!utf8.includes("\uFFFD")) return { text: utf8 };
  const decoded = decodeDelimitedBytes(bytes);
  return decoded.encoding.startsWith("utf-8")
    ? { text: utf8 }
    : { text: decoded.text, encoding: decoded.encoding };
}

/** The extension / first-4-KB heuristic `workspace_read` uses to refuse binary files. */
export async function hasBinarySample(
  absPath: string,
  ext: string,
  size: number
): Promise<boolean> {
  const sampleSize = Math.min(4096, size);
  const handle = await open(absPath, "r");
  try {
    const buf = Buffer.alloc(sampleSize);
    await handle.read(buf, 0, sampleSize, 0);
    return isBinaryFile(ext, new Uint8Array(buf));
  } finally {
    await handle.close();
  }
}

/**
 * Whole-file text for tools that analyse a file in memory (reduce, skeleton):
 * the same guards `workspace_read` applies — no binary content, no file too
 * large to hold, text decoded the way the reader shows it.
 */
export async function readGuardedText(
  absPath: string,
  label: string
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const stats = await stat(absPath);
  if (stats.isDirectory()) return { ok: false, error: `${label} is a directory, not a file.` };
  if (stats.size >= FAST_PATH_MAX_SIZE) {
    return {
      ok: false,
      error: `${label} is ${Math.round(stats.size / (1024 * 1024))} MB — too large to analyse whole. Read a window with workspace_read offset/limit, or search it with workspace_search.`
    };
  }
  if (
    stats.size > 0 &&
    (await hasBinarySample(absPath, path.extname(absPath).toLowerCase(), stats.size))
  ) {
    return { ok: false, error: `Cannot read binary file: ${label}` };
  }
  return { ok: true, text: (await readDisplayText(absPath)).text };
}
