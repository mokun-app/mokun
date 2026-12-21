/**
 * Which assistant wrote an export, decided from structure alone: the shape of
 * the parsed JSON files (top-level keys of the first record), never a word of
 * the content. An archive that matches nothing is "unknown".
 */
import { asRecord } from "../utils/unknown-record.js";
import type { ImportApp } from "./import-bundle.js";
import { looksLikeGeminiHtml } from "./gemini-takeout-html.js";
import { looksLikeGeminiActivity } from "./gemini-takeout.js";
import { parseJsonFile, type ImportFile } from "./import-source.js";

export interface SniffedFile {
  file: ImportFile;
  /** Parsed JSON; undefined for a file that is not JSON. */
  value: unknown;
  /** The app whose conversation / project shape this file has, when it has one. */
  app?: ImportApp;
}

export interface DetectedSource {
  app: ImportApp | undefined;
  files: SniffedFile[];
}

/** Ties between apps with equally many matching files break in this order. */
const APP_ORDER: readonly ImportApp[] = [
  "chatgpt",
  "claude",
  "open-webui",
  "librechat",
  "lmstudio",
  "gemini"
];

function isConversationRecord(record: Record<string, unknown>): ImportApp | undefined {
  if (asRecord(record.mapping)) return "chatgpt";
  if (Array.isArray(record.chat_messages)) return "claude";
  if (asRecord(record.chat)) return "open-webui";
  if (
    typeof record.conversationId === "string" &&
    (Array.isArray(record.messages) || Array.isArray(record.messagesTree))
  ) {
    return "librechat";
  }
  if (Array.isArray(record.messages) && record.messages.some(hasVersions)) return "lmstudio";
  if (typeof record.uuid === "string" && ("prompt_template" in record || "docs" in record)) {
    return "claude";
  }
  if (typeof record.uuid === "string" && Array.isArray(record.messages)) return "claude";
  if ("conversations_memory" in record || "memory_files" in record) return "claude";
  return undefined;
}

function hasVersions(message: unknown): boolean {
  return Array.isArray(asRecord(message)?.versions);
}

/** The app a parsed JSON value belongs to: a record, or the first record of an array. */
export function sniffJsonApp(value: unknown): ImportApp | undefined {
  const first: unknown = Array.isArray(value)
    ? (value as unknown[]).find((item) => asRecord(item))
    : value;
  const record = asRecord(first);
  const app = record ? isConversationRecord(record) : undefined;
  return app ?? (looksLikeGeminiActivity(value) ? "gemini" : undefined);
}

/**
 * Claude first hands out a list of links, one per part of the export. It is
 * JSON like the export itself, so it is easily picked in its place.
 */
export function isDownloadList({ value }: SniffedFile): boolean {
  const parts = asRecord(value)?.data_files;
  return Array.isArray(parts) && typeof asRecord(parts[0])?.export_url === "string";
}

/** The app with the most matching files; ties break by `APP_ORDER`. */
function mostMatched(sniffed: readonly SniffedFile[]): ImportApp | undefined {
  const counts = new Map<ImportApp, number>();
  for (const { app } of sniffed) if (app) counts.set(app, (counts.get(app) ?? 0) + 1);
  return APP_ORDER.filter((app) => counts.has(app)).sort(
    (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0)
  )[0];
}

/**
 * HTML is read only when no JSON names the app: other exports carry large
 * HTML renderings of the same chats that need not be decoded.
 */
export function detectFormat(files: readonly ImportFile[]): DetectedSource {
  const sniffed: SniffedFile[] = files.map((file) => {
    if (!file.base.endsWith(".json")) return { file, value: undefined };
    const value = parseJsonFile(file);
    const app = sniffJsonApp(value);
    return { file, value, ...(app ? { app } : {}) };
  });
  const fromJson = mostMatched(sniffed);
  if (fromJson) return { app: fromJson, files: sniffed };
  const withHtml = sniffed.map((entry) =>
    entry.file.base.endsWith(".html") && looksLikeGeminiHtml(entry.file.text())
      ? { ...entry, app: "gemini" as const }
      : entry
  );
  return { app: mostMatched(withHtml), files: withHtml };
}
