/**
 * The MCP tool sentences learned so far (`mcp-tool-sentences.ts`), kept in
 * `<configDir>/mcp-tool-sentences.json` (versioned store, atomic write,
 * debounced) by tool and declaration, so every chat and every later run reads
 * a tool's sentence without asking the model again. A tool whose sentence
 * could not be had is tried a bounded number of times, then left without one.
 */

import path from "node:path";

import { readJsonStore, writeJsonStore, type VersionedDoc } from "../../utils/json-store.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { DISPLAY_LOCALES } from "../../utils/display-locale.js";
import type { ToolSentences } from "./mcp-tool-sentences.js";

/** Tools kept, least recently used dropped first. @provenance cap */
const MAX_ENTRIES = 500;
/** Side calls one tool gets before it stays without a sentence. @provenance design */
const MAX_ATTEMPTS = 2;
/** Disk writes are coalesced. @provenance design */
const PERSIST_DEBOUNCE_MS = 2_000;
const STORE_SCHEMA_VERSION = 1;
export const MCP_TOOL_SENTENCES_FILE = "mcp-tool-sentences.json";

interface Entry {
  sentences: ToolSentences;
  attempts: number;
}

interface StoredEntry extends Entry {
  key: string;
}

interface StoreDoc extends VersionedDoc {
  /** Least recently used first. */
  entries: StoredEntry[];
}

function storedSentences(value: unknown): ToolSentences {
  const out: ToolSentences = {};
  if (!isRecord(value)) return out;
  for (const locale of DISPLAY_LOCALES) {
    const text = value[locale];
    if (typeof text === "string" && text) out[locale] = text;
  }
  return out;
}

export class McpToolSentenceStore {
  private readonly entries = new Map<string, Entry>();
  private writable = true;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly filePath: string) {
    this.load();
  }

  /** The tool's sentences, when some were learned. */
  get(key: string): ToolSentences | undefined {
    const entry = this.entries.get(key);
    return entry && Object.keys(entry.sentences).length > 0 ? entry.sentences : undefined;
  }

  /** Whether a side call should still try this tool: none learned and attempts left. */
  wants(key: string): boolean {
    const entry = this.entries.get(key);
    return !entry || (Object.keys(entry.sentences).length === 0 && entry.attempts < MAX_ATTEMPTS);
  }

  /** A side call's outcome for the tool: its sentences, or none (one attempt used). */
  record(key: string, sentences: ToolSentences | undefined): void {
    const attempts = (this.entries.get(key)?.attempts ?? 0) + 1;
    this.entries.delete(key);
    this.entries.set(key, { sentences: sentences ?? {}, attempts });
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    this.markDirty();
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.dirty || !this.writable) return;
    this.dirty = false;
    try {
      writeJsonStore<StoreDoc>(this.filePath, STORE_SCHEMA_VERSION, {
        schemaVersion: STORE_SCHEMA_VERSION,
        entries: [...this.entries].map(([key, entry]) => ({ key, ...entry }))
      });
    } catch (error) {
      noteSuppressedError("mcp-tool-sentence-store.persist", error, "best-effort");
    }
  }

  private load(): void {
    const { doc, source } = readJsonStore<StoreDoc>({
      path: this.filePath,
      schemaVersion: STORE_SCHEMA_VERSION,
      defaults: () => ({ schemaVersion: STORE_SCHEMA_VERSION, entries: [] }),
      onWarn: (message) => noteSuppressedError("mcp-tool-sentence-store.load", new Error(message))
    });
    this.writable = source !== "downgraded";
    for (const row of Array.isArray(doc.entries) ? (doc.entries as unknown[]) : []) {
      if (!isRecord(row) || typeof row.key !== "string") continue;
      const attempts = typeof row.attempts === "number" ? row.attempts : MAX_ATTEMPTS;
      this.entries.set(row.key, { sentences: storedSentences(row.sentences), attempts });
    }
  }

  private markDirty(): void {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), PERSIST_DEBOUNCE_MS);
    (this.timer as { unref?: () => void }).unref?.();
  }
}

const stores = new Map<string, McpToolSentenceStore>();

/** The one store of a config dir, shared by every chat of the process. */
export function mcpToolSentenceStore(configDir: string): McpToolSentenceStore {
  const filePath = path.join(path.resolve(configDir), MCP_TOOL_SENTENCES_FILE);
  let store = stores.get(filePath);
  if (!store) {
    store = new McpToolSentenceStore(filePath);
    stores.set(filePath, store);
  }
  return store;
}
