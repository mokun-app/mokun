/**
 * Open WebUI chat export (Data Controls, a chat's "Export chat", the admin
 * database export): an array of chat rows, or a single row, each wrapping
 * `chat` with either a flat `messages` list or a `history` tree (`messages`
 * by id plus `currentId`). The tree wins when present: it holds the branch
 * the user saw. Assistant text carries reasoning and tool-call transcripts as
 * `<details type="...">` blocks, which are not part of the answer.
 */
import { asRecord } from "../utils/unknown-record.js";
import type { SniffedFile } from "./detect-format.js";
import {
  emptyBundle,
  hasMessages,
  readItem,
  type ImportBundle,
  type ImportedConversation,
  type ImportedMessage
} from "./import-bundle.js";
import {
  cleanAndMask,
  cleanTitle,
  recordsOf,
  sourceId,
  textOfContent,
  toEpochMs
} from "./import-text.js";

const TRANSCRIPT_BLOCK = /<details\s+type="[^"]*"[^>]*>[\s\S]*?<\/details>/g;

/** Images and other files a message carried: only its text is imported. */
function attachmentCounts(message: Record<string, unknown>): { images: number; files: number } {
  const counts = { images: 0, files: 0 };
  for (const file of recordsOf(message.files)) {
    const contentType = typeof file.content_type === "string" ? file.content_type : "";
    const isImage = file.type === "image" || contentType.startsWith("image/");
    counts[isImage ? "images" : "files"]++;
  }
  return counts;
}

function readMessage(raw: unknown, fallbackTime: number): ImportedMessage | undefined {
  const message = asRecord(raw);
  const role = message?.role;
  if (!message || (role !== "user" && role !== "assistant")) return undefined;
  const body = textOfContent(message.content).replace(TRANSCRIPT_BLOCK, "");
  const text = cleanAndMask(body).text.trim();
  if (!text) return undefined;
  return { role, text, createdAt: toEpochMs(message.timestamp) ?? fallbackTime };
}

/** The newest leaf of a tree that names no current message. */
function newestLeafId(byId: Record<string, unknown>): string | undefined {
  let best: { id: string; time: number } | undefined;
  for (const [id, raw] of Object.entries(byId)) {
    const node = asRecord(raw);
    if (!node || (Array.isArray(node.childrenIds) && node.childrenIds.length > 0)) continue;
    const time = toEpochMs(node.timestamp) ?? 0;
    if (!best || time >= best.time) best = { id, time };
  }
  return best?.id;
}

/** Messages root-first along `currentId`'s parents. */
function historyBranch(history: Record<string, unknown>): unknown[] {
  const byId = asRecord(history.messages) ?? {};
  const branch: unknown[] = [];
  const seen = new Set<string>();
  let id = typeof history.currentId === "string" ? history.currentId : newestLeafId(byId);
  while (id && !seen.has(id)) {
    seen.add(id);
    const node = asRecord(byId[id]);
    if (!node) break;
    branch.push(node);
    id = typeof node.parentId === "string" ? node.parentId : undefined;
  }
  return branch.reverse();
}

function rawMessages(chat: Record<string, unknown>): unknown[] {
  const history = asRecord(chat.history);
  const tree = history ? historyBranch(history) : [];
  if (tree.length > 0) return tree;
  return Array.isArray(chat.messages) ? chat.messages : [];
}

function readConversation(row: Record<string, unknown>, index: number): ImportedConversation {
  const chat = asRecord(row.chat) ?? {};
  const createdAt = toEpochMs(row.created_at) ?? 0;
  const messages: ImportedMessage[] = [];
  const leftOut = { images: 0, files: 0 };
  for (const item of rawMessages(chat)) {
    const message = readMessage(item, messages.at(-1)?.createdAt ?? createdAt);
    if (!message) continue;
    messages.push(message);
    const counts = attachmentCounts(asRecord(item) ?? {});
    leftOut.images += counts.images;
    leftOut.files += counts.files;
  }
  return {
    id: sourceId(row.id, `open-webui-${index}`),
    title: cleanTitle(row.title ?? chat.title, ""),
    createdAt: createdAt || messages[0]?.createdAt || 0,
    updatedAt: toEpochMs(row.updated_at) ?? messages.at(-1)?.createdAt ?? createdAt,
    messages,
    ...(leftOut.images + leftOut.files > 0 ? { leftOut } : {})
  };
}

export function readOpenWebuiExport(files: readonly SniffedFile[]): ImportBundle {
  const bundle = emptyBundle("open-webui");
  let index = 0;
  for (const { app, value } of files) {
    if (app !== "open-webui") continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      const row = asRecord(item);
      index++;
      if (!row) {
        bundle.skipped++;
        continue;
      }
      const conversation = readItem(bundle, "open-webui-export.readConversation", () =>
        readConversation(row, index)
      );
      if (conversation && hasMessages(conversation)) bundle.conversations.push(conversation);
    }
  }
  return bundle;
}
