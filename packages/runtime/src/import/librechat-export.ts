/**
 * LibreChat conversation export: one conversation object per file (or an
 * array of them) with a flat `messages` list, or a `messagesTree` of nested
 * `children` when exported recursively. `isCreatedByUser` (or `sender`) names
 * the author; `parentMessageId` links form a tree, of which the branch ending
 * in the newest message is kept. Agent turns keep their words in `content`
 * parts and leave `text` empty.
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

type Raw = Record<string, unknown>;

function roleOf(message: Raw): "user" | "assistant" | undefined {
  if (message.isCreatedByUser === true) return "user";
  if (message.isCreatedByUser === false) return "assistant";
  const sender = typeof message.sender === "string" ? message.sender.toLowerCase() : "";
  return sender === "user" ? "user" : sender ? "assistant" : undefined;
}

/** A recursive export's nested roots as the flat list the other variant has, parents before children. */
function flattenTree(nodes: unknown, parentId?: unknown, into: Raw[] = [], depth = 0): Raw[] {
  if (!Array.isArray(nodes) || depth > 10_000) return into;
  for (const node of nodes) {
    const record = asRecord(node);
    if (!record) continue;
    const { children, ...message } = record;
    into.push(
      parentId !== undefined && message.parentMessageId === undefined
        ? { ...message, parentMessageId: parentId }
        : message
    );
    flattenTree(children, message.messageId, into, depth + 1);
  }
  return into;
}

/** The chain from the newest message up its parents, root first; a list without links stays as is. */
function activeChain(messages: Raw[]): Raw[] {
  const linked = messages.some((m) => typeof m.parentMessageId === "string" && m.messageId);
  if (!linked) return messages;
  const byId = new Map(messages.map((m) => [String(m.messageId), m]));
  const parents = new Set<unknown>(messages.map((m) => m.parentMessageId));
  const leaves = messages.filter((m) => !parents.has(m.messageId));
  const newest = [...(leaves.length ? leaves : messages)].sort(
    (a, b) => (toEpochMs(b.createdAt) ?? 0) - (toEpochMs(a.createdAt) ?? 0)
  )[0];
  const chain: Raw[] = [];
  const seen = new Set<unknown>();
  for (let node = newest; node && !seen.has(node);) {
    seen.add(node);
    chain.push(node);
    node = typeof node.parentMessageId === "string" ? byId.get(node.parentMessageId) : undefined;
  }
  return chain.reverse();
}

function readConversation(raw: Raw, index: number): ImportedConversation {
  const createdAt = toEpochMs(raw.createdAt) ?? 0;
  const source = Array.isArray(raw.messagesTree)
    ? flattenTree(raw.messagesTree)
    : (Array.isArray(raw.messages) ? raw.messages : []).flatMap((m) => {
        const record = asRecord(m);
        return record ? [record] : [];
      });
  const messages: ImportedMessage[] = [];
  for (const message of activeChain(source)) {
    const role = roleOf(message);
    const text = cleanAndMask(
      textOfContent(message.text) || textOfContent(message.content)
    ).text.trim();
    if (role && text) {
      messages.push({
        role,
        text,
        createdAt: toEpochMs(message.createdAt) ?? messages.at(-1)?.createdAt ?? createdAt
      });
    }
  }
  return {
    id: sourceId(raw.conversationId, `librechat-${index}`),
    title: cleanTitle(raw.title, ""),
    createdAt: createdAt || messages[0]?.createdAt || 0,
    updatedAt: toEpochMs(raw.updatedAt) ?? messages.at(-1)?.createdAt ?? createdAt,
    messages
  };
}

export function readLibrechatExport(files: readonly SniffedFile[]): ImportBundle {
  const bundle = emptyBundle("librechat");
  let index = 0;
  for (const { app, value } of files) {
    if (app !== "librechat") continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      const raw = asRecord(item);
      index++;
      if (!raw) {
        bundle.skipped++;
        continue;
      }
      const conversation = readItem(bundle, "librechat-export.readConversation", () =>
        readConversation(raw, index)
      );
      if (conversation && hasMessages(conversation)) bundle.conversations.push(conversation);
    }
  }
  return bundle;
}
