/**
 * ChatGPT data export: `conversations.json` (or numbered `conversations-*.json`)
 * holds one tree of message nodes per conversation; the chat the user saw is
 * the path from `current_node` up to the root. Missing fields are skipped, a
 * conversation that cannot be read is counted.
 */
import { asRecord } from "../utils/unknown-record.js";
import { resolveChatgptMarkers } from "./chatgpt-markers.js";
import type { SniffedFile } from "./detect-format.js";
import {
  emptyBundle,
  hasMessages,
  readItem,
  type ImportBundle,
  type ImportedConversation,
  type ImportedMessage,
  type ImportedProject,
  type ProfileProposal
} from "./import-bundle.js";
import {
  cleanAndMask,
  cleanImportText,
  cleanTitle,
  nonEmptyString,
  sourceId,
  textOfContent,
  toEpochMs
} from "./import-text.js";

const PROJECT_ID_PREFIX = "g-p-";
/** Shown for a project none of whose chats has a title. */
const UNNAMED_PROJECT = "ChatGPT";
const PROJECT_FIELDS = ["gizmo_id", "project_id", "conversation_template_id"] as const;
const SETTINGS_FILES = new Set([
  "user.json",
  "user_settings.json",
  "model_settings.json",
  "custom_instructions.json"
]);

/** The node ids of the visible branch, root first. */
function activeBranch(mapping: Record<string, unknown>, currentNode: unknown): string[] {
  let id = nonEmptyString(currentNode) ?? latestLeaf(mapping);
  const branch: string[] = [];
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const node = asRecord(mapping[id]);
    if (!node) break;
    branch.push(id);
    id = nonEmptyString(node.parent);
  }
  return branch.reverse();
}

/** A leaf with the newest message, for exports that carry no `current_node`. */
function latestLeaf(mapping: Record<string, unknown>): string | undefined {
  let best: { id: string; time: number } | undefined;
  for (const [id, raw] of Object.entries(mapping)) {
    const node = asRecord(raw);
    if (!node || (Array.isArray(node.children) && node.children.length > 0)) continue;
    const time = toEpochMs(asRecord(node.message)?.create_time) ?? 0;
    if (!best || time >= best.time) best = { id, time };
  }
  return best?.id;
}

/** The message of a node when the user saw it in the chat. */
function shownMessage(node: unknown): Record<string, unknown> | undefined {
  const message = asRecord(asRecord(node)?.message);
  if (asRecord(message?.metadata)?.is_visually_hidden_from_conversation === true) return undefined;
  // A call to a tool (browser, image tool) is addressed to it, not to the user.
  if (typeof message?.recipient === "string" && message.recipient !== "all") return undefined;
  return message;
}

function recordsOf(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).map(asRecord).filter((record) => record !== undefined);
}

interface MessageMedia {
  images: number;
  files: number;
  /** File names of everything attached. */
  names: string[];
}

/** Pictures in the body (sent or generated) and the other files attached to it. */
function mediaOf(message: Record<string, unknown>): MessageMedia {
  const parts = recordsOf(asRecord(message.content)?.parts);
  const attachments = recordsOf(asRecord(message.metadata)?.attachments);
  const isImage = (file: Record<string, unknown>) =>
    typeof file.mime_type === "string" && file.mime_type.startsWith("image/");
  return {
    images: parts.filter((part) => part.content_type === "image_asset_pointer").length,
    files: attachments.filter((file) => !isImage(file)).length,
    names: attachments.flatMap((file) => nonEmptyString(file.name) ?? [])
  };
}

function readMessage(
  message: Record<string, unknown>,
  media: MessageMedia,
  fallbackTime: number
): ImportedMessage | undefined {
  const role = asRecord(message.author)?.role;
  if (role !== "user" && role !== "assistant") return undefined;
  const written = textOfContent(message.content);
  const seen = role === "assistant" ? resolveChatgptMarkers(written, message.metadata) : written;
  // A turn that was only a picture keeps its place, so the answer to it still has a question.
  const shown = seen.trim() || media.names.map((name) => `[${name}]`).join(" ");
  const text = cleanAndMask(shown).text.trim();
  if (!text) return undefined;
  return { role, text, createdAt: toEpochMs(message.create_time) ?? fallbackTime };
}

function readConversation(raw: Record<string, unknown>, index: number): ImportedConversation {
  const mapping = asRecord(raw.mapping) ?? {};
  const createdAt = toEpochMs(raw.create_time) ?? 0;
  const messages: ImportedMessage[] = [];
  const leftOut = { images: 0, files: 0 };
  for (const id of activeBranch(mapping, raw.current_node)) {
    const shown = shownMessage(mapping[id]);
    if (!shown) continue;
    const media = mediaOf(shown);
    leftOut.images += media.images;
    leftOut.files += media.files;
    const message = readMessage(shown, media, messages.at(-1)?.createdAt ?? createdAt);
    if (message) messages.push(message);
  }
  const lastTime = messages.at(-1)?.createdAt ?? createdAt;
  return {
    id: sourceId(raw.conversation_id ?? raw.id, `chatgpt-${index}`),
    title: cleanTitle(raw.title, ""),
    createdAt: createdAt || messages[0]?.createdAt || 0,
    updatedAt: toEpochMs(raw.update_time) ?? lastTime,
    messages,
    ...(leftOut.images + leftOut.files > 0 ? { leftOut } : {})
  };
}

function projectIdOf(raw: Record<string, unknown>): string | undefined {
  for (const field of PROJECT_FIELDS) {
    const value = nonEmptyString(raw[field]);
    if (value?.startsWith(PROJECT_ID_PREFIX)) return value;
  }
  return undefined;
}

/**
 * An export names its projects by id only, which tells the user nothing: the
 * title of the project's most recent chat does.
 */
function projectName(conversations: readonly ImportedConversation[]): string {
  const newestFirst = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);
  return newestFirst.find(({ title }) => title)?.title ?? UNNAMED_PROJECT;
}

/** Group chats and Codex tasks: other shapes than a conversation tree, counted but not imported. */
function otherChatsIn({ file, value }: SniffedFile): Record<string, unknown>[] {
  if (file.base === "group_chats.json") return recordsOf(asRecord(value)?.chats);
  return file.base === "codex.json" ? recordsOf(value) : [];
}

function countOtherChats(files: readonly SniffedFile[]): number {
  return new Set(files.flatMap(otherChatsIn).map((chat, at) => sourceId(chat.id, `${at}`))).size;
}

/** Standing instructions from a settings file, if the archive has one. */
function readCustomInstructions(files: readonly SniffedFile[]): {
  text?: string;
  profile?: ProfileProposal;
} {
  const settings = files.filter(({ file }) => SETTINGS_FILES.has(file.base));
  // One record, or a list with one record per account.
  for (const record of settings.flatMap(({ value }) =>
    recordsOf(Array.isArray(value) ? value : [value])
  )) {
    const nested = record.custom_instructions;
    const source = asRecord(nested) ?? record;
    const about = nonEmptyString(source.about_user_message);
    const respond = nonEmptyString(source.about_model_message);
    const plain = nonEmptyString(nested);
    if (!about && !respond && !plain) continue;
    const profile: ProfileProposal = {
      ...(about ? { aboutUser: cleanAndMask(about).text } : {}),
      ...(respond || plain ? { responseInstructions: cleanAndMask((respond ?? plain)!).text } : {})
    };
    const text = cleanImportText([about, respond, plain].filter(Boolean).join("\n\n"));
    return { text, profile };
  }
  return {};
}

export function readChatgptExport(files: readonly SniffedFile[]): ImportBundle {
  const bundle = emptyBundle("chatgpt");
  const projects = new Map<string, ImportedProject>();
  let index = 0;
  for (const { app, value } of files) {
    if (app !== "chatgpt" || !Array.isArray(value)) continue;
    for (const item of value) {
      const raw = asRecord(item);
      index++;
      if (!raw) {
        bundle.skipped++;
        continue;
      }
      const conversation = readItem(bundle, "chatgpt-export.readConversation", () =>
        readConversation(raw, index)
      );
      if (!conversation || !hasMessages(conversation)) continue;
      const projectId = projectIdOf(raw);
      if (!projectId) {
        bundle.conversations.push(conversation);
        continue;
      }
      const project = projects.get(projectId) ?? {
        id: projectId,
        name: cleanTitle(raw.project_name ?? raw.gizmo_name, ""),
        files: [],
        conversations: []
      };
      project.conversations.push(conversation);
      projects.set(projectId, project);
    }
  }
  bundle.projects = [...projects.values()].map((project) =>
    project.name
      ? project
      : { ...project, name: projectName(project.conversations), nameFromChat: true }
  );
  const otherChats = countOtherChats(files);
  if (otherChats > 0) bundle.leftOutChats = otherChats;
  const instructions = readCustomInstructions(files);
  if (instructions.text) bundle.customInstructions = instructions.text;
  if (instructions.profile) bundle.profile = instructions.profile;
  return bundle;
}
