/**
 * Open WebUI chat export: an array of chat rows, each wrapping `chat` with
 * either a flat `messages` list or a `history` tree (`messages` by id plus
 * `currentId`). The tree wins when present: it holds the branch the user saw.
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
import { cleanAndMask, cleanTitle, sourceId, textOfContent, toEpochMs } from "./import-text.js";

function readMessage(raw: unknown, fallbackTime: number): ImportedMessage | undefined {
  const message = asRecord(raw);
  const role = message?.role;
  if (!message || (role !== "user" && role !== "assistant")) return undefined;
  const text = cleanAndMask(textOfContent(message.content)).text.trim();
  if (!text) return undefined;
  return { role, text, createdAt: toEpochMs(message.timestamp) ?? fallbackTime };
}

/** Messages root-first along `currentId`'s parents. */
function historyBranch(history: Record<string, unknown>): unknown[] {
  const byId = asRecord(history.messages) ?? {};
  const branch: unknown[] = [];
  const seen = new Set<string>();
  let id = typeof history.currentId === "string" ? history.currentId : undefined;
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
  if (history && typeof history.currentId === "string") return historyBranch(history);
  return Array.isArray(chat.messages) ? chat.messages : [];
}

function readConversation(row: Record<string, unknown>, index: number): ImportedConversation {
  const chat = asRecord(row.chat) ?? {};
  const createdAt = toEpochMs(row.created_at) ?? 0;
  const messages: ImportedMessage[] = [];
  for (const item of rawMessages(chat)) {
    const message = readMessage(item, messages.at(-1)?.createdAt ?? createdAt);
    if (message) messages.push(message);
  }
  return {
    id: sourceId(row.id, `open-webui-${index}`),
    title: cleanTitle(row.title ?? chat.title, ""),
    createdAt: createdAt || messages[0]?.createdAt || 0,
    updatedAt: toEpochMs(row.updated_at) ?? messages.at(-1)?.createdAt ?? createdAt,
    messages
  };
}

export function readOpenWebuiExport(files: readonly SniffedFile[]): ImportBundle {
  const bundle = emptyBundle("open-webui");
  let index = 0;
  for (const { app, value } of files) {
    if (app !== "open-webui" || !Array.isArray(value)) continue;
    for (const item of value) {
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
