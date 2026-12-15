/**
 * Claude data export: `conversations.json` (chat_messages per conversation),
 * projects (instructions + documents), memories and design chats, the latter
 * three as one list or as a folder with a file each. An export arrives split
 * over several zips; every file of every zip is read and merged by id.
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
  recordsOf,
  sourceId,
  textOfContent,
  textOrNames,
  toEpochMs
} from "./import-text.js";
import { candidatesFromItems, splitPastedList } from "./pasted-list.js";

/** Characters a project's summary field holds; a longer description becomes a project file. @provenance contract */
const SUMMARY_MAX_CHARS = 4_000;
const IMAGE_NAME_RE = /\.(?:png|jpe?g|gif|webp|heic)$/i;

/** The parent id of a conversation's first message. */
const NO_PARENT = "00000000-0000-4000-8000-000000000000";

/** " ([host](url))" for the pages one place in an answer cites. */
function sourceLinks(citations: readonly Record<string, unknown>[]): string {
  const urls = new Set(citations.flatMap((c) => nonEmptyString(asRecord(c.details)?.url) ?? []));
  const links = [...urls].flatMap((url) => {
    if (!/^https?:/i.test(url) || !URL.canParse(url)) return [];
    const { hostname, href } = new URL(url);
    const target = href.replace(/\(/g, "%28").replace(/\)/g, "%29");
    return [`[${hostname.replace(/^www\./, "")}](${target})`];
  });
  return links.length > 0 ? ` (${links.join(", ")})` : "";
}

/** A text block with its sources as links behind the words they support; offsets count code points. */
function withSources(block: Record<string, unknown>): Record<string, unknown> {
  const byEnd = new Map<number, Record<string, unknown>[]>();
  for (const citation of recordsOf(block.citations)) {
    if (typeof citation.end_index !== "number") continue;
    byEnd.set(citation.end_index, [...(byEnd.get(citation.end_index) ?? []), citation]);
  }
  if (byEnd.size === 0 || typeof block.text !== "string") return block;
  const points = Array.from(block.text);
  for (const end of [...byEnd.keys()].sort((a, b) => b - a)) {
    points.splice(end, 0, sourceLinks(byEnd.get(end)!));
  }
  return { ...block, text: points.join("") };
}

/** The files of a message: named once, though a text file is listed as attachment and as file. */
function fileNamesOf(message: Record<string, unknown>): string[] {
  const listed = [...recordsOf(message.attachments), ...recordsOf(message.files)];
  return [...new Set(listed.flatMap((file) => nonEmptyString(file.file_name) ?? []))];
}

function readMessage(
  message: Record<string, unknown>,
  names: readonly string[],
  fallbackTime: number
): ImportedMessage | undefined {
  const role =
    message.sender === "human" ? "user" : message.sender === "assistant" ? "assistant" : undefined;
  if (!role) return undefined;
  const blocks = recordsOf(message.content).map(withSources);
  const written = textOfContent(blocks.length > 0 ? blocks : message.text);
  const text = cleanAndMask(textOrNames(written, names)).text.trim();
  if (!text) return undefined;
  return { role, text, createdAt: toEpochMs(message.created_at) ?? fallbackTime };
}

/**
 * The branch the chat ended on: an edited question or a regenerated answer
 * leaves its older version in the list. A message without a parent follows
 * the one before it.
 */
function lastBranch(messages: Record<string, unknown>[]): Record<string, unknown>[] {
  const at = new Map(messages.map((message, index) => [message.uuid, index]));
  const branch = new Set<number>();
  let index = messages.length - 1;
  while (index >= 0 && !branch.has(index)) {
    branch.add(index);
    const parent = messages[index]!.parent_message_uuid;
    const known = typeof parent === "string" ? at.get(parent) : undefined;
    index = parent === NO_PARENT ? -1 : (known ?? index - 1);
  }
  return messages.filter((_message, position) => branch.has(position));
}

function readConversation(raw: Record<string, unknown>, index: number): ImportedConversation {
  const createdAt = toEpochMs(raw.created_at) ?? 0;
  const messages: ImportedMessage[] = [];
  const leftOut = { images: 0, files: 0 };
  for (const item of lastBranch(recordsOf(raw.chat_messages))) {
    const names = fileNamesOf(item);
    const images = names.filter((name) => IMAGE_NAME_RE.test(name)).length;
    leftOut.images += images;
    leftOut.files += names.length - images;
    const message = readMessage(item, names, messages.at(-1)?.createdAt ?? createdAt);
    if (message) messages.push(message);
  }
  return {
    id: sourceId(raw.uuid, `claude-${index}`),
    title: cleanTitle(raw.name ?? raw.title, ""),
    createdAt: createdAt || messages[0]?.createdAt || 0,
    updatedAt: toEpochMs(raw.updated_at) ?? messages.at(-1)?.createdAt ?? createdAt,
    messages,
    ...(leftOut.images + leftOut.files > 0 ? { leftOut } : {})
  };
}

/** A chat of Claude's design tool in the shape of an ordinary one. */
function designChat(raw: Record<string, unknown>): Record<string, unknown> {
  const messages = recordsOf(raw.messages).map((message) => ({
    uuid: message.uuid,
    sender: message.role === "user" ? "human" : message.role,
    text: asRecord(message.content)?.content,
    created_at: message.created_at
  }));
  return { ...raw, chat_messages: messages };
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
  const description = cleanAndMask(nonEmptyString(raw.description) ?? "").text;
  const fitsSummary = description.length <= SUMMARY_MAX_CHARS;
  if (description && !fitsSummary) files.unshift({ name: "description.md", text: description });
  return {
    id,
    name: cleanTitle(raw.name, id),
    ...(description && fitsSummary ? { summary: description } : {}),
    ...(instructions ? { instructions: cleanAndMask(instructions).text } : {}),
    files,
    conversations: []
  };
}

function projectUuidOf(raw: Record<string, unknown>): string | undefined {
  return nonEmptyString(raw.project_uuid) ?? nonEmptyString(asRecord(raw.project)?.uuid);
}

interface MemoryText {
  text: string;
  projectId?: string;
  date?: string;
}

/** The head of a memory file (`---` … `---`): its topic and tags, not a memory. */
const FILE_HEAD_RE = /^---\n[\s\S]*?\n---(?:\n|$)/;
/** How Claude learned a line, e.g. `- [stated] …`. */
const LINE_ORIGIN_RE = /^(\s*[-*] )\[\w+\] /gm;

function memoryFileText(file: Record<string, unknown>): MemoryText[] {
  const content = nonEmptyString(file.content);
  if (!content) return [];
  const projectId = /^\/projects\/([^/]+)\//.exec(String(file.path))?.[1];
  const date = nonEmptyString(file.updated_at)?.slice(0, 10);
  return [
    {
      text: content.replace(/\r\n?/g, "\n").replace(FILE_HEAD_RE, "").replace(LINE_ORIGIN_RE, "$1"),
      ...(projectId ? { projectId } : {}),
      ...(date ? { date } : {})
    }
  ];
}

/**
 * Memory text a record carries. `memory_files` hold one fact per line and the
 * summaries (`conversations_memory`, `project_memories`) retell the same facts
 * as prose, so the summaries count only without files.
 */
function memoryTextsOf(value: unknown): MemoryText[] {
  if (typeof value === "string") return [{ text: value }];
  if (Array.isArray(value)) return value.flatMap(memoryTextsOf);
  const record = asRecord(value);
  if (!record) return [];
  const fromFiles = recordsOf(record.memory_files).flatMap(memoryFileText);
  if (fromFiles.length > 0) return fromFiles;
  const out: MemoryText[] = [];
  for (const key of ["conversations_memory", "text", "content", "memory"]) {
    if (typeof record[key] === "string") out.push({ text: record[key] });
  }
  const perProject = asRecord(record.project_memories);
  for (const [projectId, text] of Object.entries(perProject ?? {})) {
    if (typeof text === "string") out.push({ text, projectId });
  }
  return out;
}

/** `memories.json`, or one file per account in a `memories/` folder. */
function isMemoryFile({ file, value }: SniffedFile): boolean {
  return value !== undefined && /(?:^|\/)memor[^/]*(?:\/[^/]+)?$/.test(file.name);
}

function readMemories(files: readonly SniffedFile[]): MemoryCandidate[] {
  const out: MemoryCandidate[] = [];
  for (const { text, projectId, date } of files
    .filter(isMemoryFile)
    .flatMap(({ value }) => memoryTextsOf(value))) {
    const items = splitPastedList(text).map((item) => (date ? { date, ...item } : item));
    out.push(...candidatesFromItems(items, out.length + 1, projectId));
  }
  return out;
}

export function readClaudeExport(files: readonly SniffedFile[]): ImportBundle {
  const bundle = emptyBundle("claude");
  const projects = new Map<string, ImportedProject>();
  const loose: Array<{ conversation: ImportedConversation; projectId?: string }> = [];
  let index = 0;
  for (const { file, app, value } of files) {
    if (app !== "claude" || isMemoryFile({ file, value })) continue;
    // A list of records, or a file of its own per project and per design chat.
    for (const item of Array.isArray(value) ? (value as unknown[]) : [value]) {
      const record = asRecord(item);
      const raw = record && Array.isArray(record.messages) ? designChat(record) : record;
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
  const anyLinked = bundle.projects.some((project) => project.conversations.length > 0);
  if (projects.size > 0 && loose.length > 0 && !anyLinked) bundle.projectChatsUnknown = true;
  bundle.memories = readMemories(files).map((memory) =>
    memory.projectId && !projects.has(memory.projectId) ? withoutProject(memory) : memory
  );
  return bundle;
}

function withoutProject(memory: MemoryCandidate): MemoryCandidate {
  const { projectId: _unknown, ...rest } = memory;
  return rest;
}
