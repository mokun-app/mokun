/**
 * LM Studio conversations (`~/.lmstudio/conversations/*.json`): one file per
 * conversation, each message holding `versions` of which `currentlySelected`
 * is the one on screen. Files and messages that do not fit are skipped.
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
import { cleanAndMask, cleanTitle, textOfContent, toEpochMs } from "./import-text.js";

type Raw = Record<string, unknown>;

function selectedVersion(message: Raw): Raw | undefined {
  const versions = (Array.isArray(message.versions) ? message.versions : []).flatMap((v) => {
    const record = asRecord(v);
    return record ? [record] : [];
  });
  const index = typeof message.currentlySelected === "number" ? message.currentlySelected : 0;
  return versions[index] ?? versions[0];
}

function readMessage(raw: unknown, fallbackTime: number): ImportedMessage | undefined {
  const message = asRecord(raw);
  const version = message ? selectedVersion(message) : undefined;
  const role = version?.role;
  if (!version || (role !== "user" && role !== "assistant")) return undefined;
  const text = cleanAndMask(textOfContent(version.content)).text.trim();
  return text ? { role, text, createdAt: fallbackTime } : undefined;
}

function readConversation(raw: Raw, fileName: string): ImportedConversation {
  const createdAt = toEpochMs(raw.createdAt) ?? 0;
  const updatedAt = toEpochMs(raw.lastUsedAt ?? raw.updatedAt) ?? createdAt;
  const messages: ImportedMessage[] = [];
  for (const item of Array.isArray(raw.messages) ? raw.messages : []) {
    const message = readMessage(item, messages.at(-1)?.createdAt ?? createdAt);
    if (message) messages.push(message);
  }
  return {
    id: `lmstudio-${fileName.replace(/\.json$/, "")}`,
    title: cleanTitle(raw.name, ""),
    createdAt,
    updatedAt,
    messages
  };
}

export function readLmstudioFolder(files: readonly SniffedFile[]): ImportBundle {
  const bundle = emptyBundle("lmstudio");
  for (const { app, value, file } of files) {
    if (app !== "lmstudio") continue;
    const raw = asRecord(value);
    if (!raw) {
      bundle.skipped++;
      continue;
    }
    const conversation = readItem(bundle, "lmstudio-folder.readConversation", () =>
      readConversation(raw, file.name.replace(/\//g, "-"))
    );
    if (conversation && hasMessages(conversation)) bundle.conversations.push(conversation);
  }
  return bundle;
}
