/**
 * ChatGPT data export: `conversations.json` (or numbered `conversations-*.json`)
 * holds one tree of message nodes per conversation; the chat the user saw is
 * the path from `current_node` up to the root. Missing fields are skipped, a
 * conversation that cannot be read is counted.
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

function readMessage(node: unknown, fallbackTime: number): ImportedMessage | undefined {
  const message = asRecord(asRecord(node)?.message);
  if (!message) return undefined;
  const role = asRecord(message.author)?.role;
  if (role !== "user" && role !== "assistant") return undefined;
  if (asRecord(message.metadata)?.is_visually_hidden_from_conversation === true) return undefined;
  // A call to a tool (browser, image tool) is addressed to it, not to the user.
  if (typeof message.recipient === "string" && message.recipient !== "all") return undefined;
  const text = cleanAndMask(textOfContent(message.content)).text.trim();
  if (!text) return undefined;
  return { role, text, createdAt: toEpochMs(message.create_time) ?? fallbackTime };
}

function readConversation(raw: Record<string, unknown>, index: number): ImportedConversation {
  const mapping = asRecord(raw.mapping) ?? {};
  const createdAt = toEpochMs(raw.create_time) ?? 0;
  const messages: ImportedMessage[] = [];
  for (const id of activeBranch(mapping, raw.current_node)) {
    const message = readMessage(mapping[id], messages.at(-1)?.createdAt ?? createdAt);
    if (message) messages.push(message);
  }
  const lastTime = messages.at(-1)?.createdAt ?? createdAt;
  return {
    id: sourceId(raw.conversation_id ?? raw.id, `chatgpt-${index}`),
    title: cleanTitle(raw.title, ""),
    createdAt: createdAt || messages[0]?.createdAt || 0,
    updatedAt: toEpochMs(raw.update_time) ?? lastTime,
    messages
  };
}

function projectIdOf(raw: Record<string, unknown>): string | undefined {
  for (const field of PROJECT_FIELDS) {
    const value = nonEmptyString(raw[field]);
    if (value?.startsWith(PROJECT_ID_PREFIX)) return value;
  }
  return undefined;
}

function projectNameOf(raw: Record<string, unknown>, id: string): string {
  return cleanTitle(raw.project_name ?? raw.gizmo_name, id);
}

/** Standing instructions from a settings file, if the archive has one. */
function readCustomInstructions(files: readonly SniffedFile[]): {
  text?: string;
  profile?: ProfileProposal;
} {
  for (const { file, value } of files) {
    const record = asRecord(value);
    if (!record || !SETTINGS_FILES.has(file.base)) continue;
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
        name: projectNameOf(raw, projectId),
        files: [],
        conversations: []
      };
      project.conversations.push(conversation);
      projects.set(projectId, project);
    }
  }
  bundle.projects = [...projects.values()];
  const instructions = readCustomInstructions(files);
  if (instructions.text) bundle.customInstructions = instructions.text;
  if (instructions.profile) bundle.profile = instructions.profile;
  return bundle;
}
