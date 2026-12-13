/**
 * Claude data export: `conversations.json` (chat_messages per conversation),
 * optional `projects.json` (instructions + documents) and an optional memory
 * file. An export can arrive split over several zips; every file of every zip
 * is read and merged by id.
 */
import { asRecord } from "../utils/unknown-record.js";
import type { SniffedFile } from "./detect-format.js";
import {
  emptyBundle,
  hasMessages,
  readItem,
  type ImportBundle,
  type ImportedConversation,
  type ImportedMessage,
  type ImportedProject,
  type MemoryCandidate
} from "./import-bundle.js";
import {
  cleanAndMask,
  cleanTitle,
  nonEmptyString,
  sourceId,
  textOfContent,
  toEpochMs
} from "./import-text.js";
import { candidatesFromItems, splitPastedList } from "./pasted-list.js";

function readMessage(raw: unknown, fallbackTime: number): ImportedMessage | undefined {
  const message = asRecord(raw);
  if (!message) return undefined;
  const role =
    message.sender === "human" ? "user" : message.sender === "assistant" ? "assistant" : undefined;
  if (!role) return undefined;
  const text = cleanAndMask(
    textOfContent(message.content) || textOfContent(message.text)
  ).text.trim();
  if (!text) return undefined;
  return { role, text, createdAt: toEpochMs(message.created_at) ?? fallbackTime };
}

function readConversation(raw: Record<string, unknown>, index: number): ImportedConversation {
  const createdAt = toEpochMs(raw.created_at) ?? 0;
  const messages: ImportedMessage[] = [];
  for (const item of Array.isArray(raw.chat_messages) ? raw.chat_messages : []) {
    const message = readMessage(item, messages.at(-1)?.createdAt ?? createdAt);
    if (message) messages.push(message);
  }
  return {
    id: sourceId(raw.uuid, `claude-${index}`),
    title: cleanTitle(raw.name, ""),
    createdAt: createdAt || messages[0]?.createdAt || 0,
    updatedAt: toEpochMs(raw.updated_at) ?? messages.at(-1)?.createdAt ?? createdAt,
    messages
  };
}

function readProject(raw: Record<string, unknown>, index: number): ImportedProject {
  const id = sourceId(raw.uuid, `claude-project-${index}`);
  const instructions = nonEmptyString(raw.prompt_template);
  const files = (Array.isArray(raw.docs) ? raw.docs : []).flatMap((doc) => {
    const record = asRecord(doc);
    const name = nonEmptyString(record?.filename ?? record?.file_name);
    const content = typeof record?.content === "string" ? record.content : undefined;
    return name && content ? [{ name, text: cleanAndMask(content).text }] : [];
  });
  return {
    id,
    name: cleanTitle(raw.name, id),
    ...(instructions ? { instructions: cleanAndMask(instructions).text } : {}),
    files,
    conversations: []
  };
}

function projectUuidOf(raw: Record<string, unknown>): string | undefined {
  return nonEmptyString(raw.project_uuid) ?? nonEmptyString(asRecord(raw.project)?.uuid);
}

/** Memory text a record carries: `conversations_memory`, `project_memories` per project, or a plain text field. */
function memoryTextsOf(value: unknown): Array<{ text: string; projectId?: string }> {
  if (typeof value === "string") return [{ text: value }];
  if (Array.isArray(value)) return value.flatMap(memoryTextsOf);
  const record = asRecord(value);
  if (!record) return [];
  const out: Array<{ text: string; projectId?: string }> = [];
  for (const key of ["conversations_memory", "text", "content", "memory"]) {
    if (typeof record[key] === "string") out.push({ text: record[key] });
  }
  const perProject = asRecord(record.project_memories);
  for (const [projectId, text] of Object.entries(perProject ?? {})) {
    if (typeof text === "string") out.push({ text, projectId });
  }
  return out;
}

function readMemories(files: readonly SniffedFile[]): MemoryCandidate[] {
  const out: MemoryCandidate[] = [];
  for (const { file, value } of files) {
    if (!file.base.startsWith("memor") || value === undefined) continue;
    for (const { text, projectId } of memoryTextsOf(value)) {
      out.push(...candidatesFromItems(splitPastedList(text), out.length + 1, projectId));
    }
  }
  return out;
}

export function readClaudeExport(files: readonly SniffedFile[]): ImportBundle {
  const bundle = emptyBundle("claude");
  const projects = new Map<string, ImportedProject>();
  const loose: Array<{ conversation: ImportedConversation; projectId?: string }> = [];
  let index = 0;
  for (const { app, value } of files) {
    if (app !== "claude" || !Array.isArray(value)) continue;
    for (const item of value) {
      const raw = asRecord(item);
      index++;
      if (!raw) {
        bundle.skipped++;
      } else if (!Array.isArray(raw.chat_messages)) {
        const project = readItem(bundle, "claude-export.readProject", () =>
          readProject(raw, index)
        );
        if (project) projects.set(project.id, project);
      } else {
        const conversation = readItem(bundle, "claude-export.readConversation", () =>
          readConversation(raw, index)
        );
        const projectId = projectUuidOf(raw);
        if (conversation && hasMessages(conversation)) {
          loose.push({ conversation, ...(projectId ? { projectId } : {}) });
        }
      }
    }
  }
  const seen = new Set<string>();
  for (const { conversation, projectId } of loose) {
    if (seen.has(conversation.id)) continue;
    seen.add(conversation.id);
    const project = projectId ? projects.get(projectId) : undefined;
    (project ? project.conversations : bundle.conversations).push(conversation);
  }
  bundle.projects = [...projects.values()];
  bundle.memories = readMemories(files).map((memory) =>
    memory.projectId && !projects.has(memory.projectId) ? withoutProject(memory) : memory
  );
  return bundle;
}

function withoutProject(memory: MemoryCandidate): MemoryCandidate {
  const { projectId: _unknown, ...rest } = memory;
  return rest;
}
