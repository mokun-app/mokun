/**
 * What the runtime's `previewImport` / `commitImport` / `getImportStatus` answer
 * (`packages/runtime/src/ipc/protocol/import.ts`), read leniently. The client
 * decides nothing about the content: the runtime read, redacted and flagged it;
 * these readers only shape it for the review.
 */

import { isRecord } from "./is-record.js";

export const IMPORT_APPS = [
  "chatgpt",
  "claude",
  "gemini",
  "copilot",
  "open-webui",
  "librechat",
  "lmstudio",
  "other"
] as const;
export type ImportApp = (typeof IMPORT_APPS)[number];

export interface ImportMemory {
  id: string;
  text: string;
  projectId?: string;
  /** ISO date the source recorded it. */
  date?: string;
  category?: string;
  /** The text changed under secret redaction: it never stays. */
  secret: boolean;
  /** A plan whose date is over. */
  past: boolean;
  /** Id of a newer line that says the opposite. */
  supersededBy?: string;
  defaultKeep: boolean;
}

export interface ImportProject {
  id: string;
  name: string;
  /** The export has no name for it: `name` is the title of its latest chat. */
  nameFromChat?: true;
  hasInstructions: boolean;
  fileCount: number;
  conversationCount: number;
}

export interface ImportProfile {
  preferredName?: string;
  aboutUser?: string;
  responseInstructions?: string;
}

export interface ImportStyle {
  answerLength?: string;
  answerTone?: string;
  answerStructure?: boolean;
  answerEmoji?: boolean;
  answerLanguage?: string;
}

export interface ImportPreview {
  previewId: string;
  app: ImportApp;
  sorted: boolean;
  profile: ImportProfile;
  style: ImportStyle;
  memories: ImportMemory[];
  projects: ImportProject[];
  /** The export does not say which chat belongs to which project. */
  projectChatsUnknown?: true;
  looseConversations: { count: number; earliest?: string; latest?: string };
  customInstructions?: string;
  /** Items of the export the runtime could not read. */
  skipped: number;
  /** What the export holds that does not come along. */
  leftOut: { images: number; files: number; chats: number };
}

/** A preview, a refusal in the runtime's words, or the user closing the picker. */
export type ImportPreviewOutcome =
  | { kind: "ok"; preview: ImportPreview }
  | { kind: "refused"; error: string }
  | { kind: "cancelled" };

export type ImportChatChoice = "sidebar" | "searchable" | "none";

export interface ImportCommitParams {
  previewId: string;
  profile?: ImportProfile;
  style?: ImportStyle;
  memories: Array<{ id: string; text: string }>;
  projectIds: string[];
  chats: ImportChatChoice;
  rememberGeneralChats?: boolean;
  learn?: { provider: string; model: string };
}

export interface ImportCommitted {
  batchId: string;
  counts: { memories: number; projects: number; files: number; chats: number };
  generalMemoryInactive: boolean;
  learning: boolean;
}

export type ImportCommitOutcome =
  { kind: "ok"; committed: ImportCommitted } | { kind: "refused"; error: string };

export interface ImportBatch {
  batchId: string;
  app: ImportApp;
  createdAt: string;
  counts: { memories: number; projects: number; chats: number };
}

export interface ImportStatus {
  batches: ImportBatch[];
  learning?: { batchId: string; done: number; total: number };
}

/** What an undo left in place: imported chats written on since, and their projects. */
export interface ImportUndoKept {
  chats: Array<{ id: string; title?: string }>;
  projects: Array<{ id: string; name?: string }>;
}

export interface ImportUndoOutcome {
  success: boolean;
  removed: { memories: number; chats: number; projects: number };
  kept?: ImportUndoKept;
  error?: string;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;
const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

export function readImportApp(value: unknown): ImportApp {
  return (IMPORT_APPS as readonly unknown[]).includes(value) ? (value as ImportApp) : "other";
}

function readMemory(value: unknown): ImportMemory | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const body = typeof value.text === "string" ? value.text : undefined;
  if (!id || body === undefined) return null;
  const flags = isRecord(value.flags) ? value.flags : {};
  const projectId = text(value.projectId);
  const date = text(value.date);
  const category = text(value.category);
  const supersededBy = text(flags.supersededBy);
  return {
    id,
    text: body,
    ...(projectId ? { projectId } : {}),
    ...(date ? { date } : {}),
    ...(category ? { category } : {}),
    secret: flags.secret === true,
    past: flags.past === true,
    ...(supersededBy ? { supersededBy } : {}),
    defaultKeep: value.defaultKeep === true
  };
}

function readProject(value: unknown): ImportProject | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  if (!id) return null;
  return {
    id,
    name: text(value.name) ?? id,
    ...(value.nameFromChat === true ? { nameFromChat: true as const } : {}),
    hasInstructions: value.hasInstructions === true,
    fileCount: count(value.fileCount),
    conversationCount: count(value.conversationCount)
  };
}

function readList<T>(value: unknown, read: (entry: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.flatMap((entry) => read(entry) ?? []) : [];
}

function readProfile(value: unknown): ImportProfile {
  const record = isRecord(value) ? value : {};
  const out: ImportProfile = {};
  for (const key of ["preferredName", "aboutUser", "responseInstructions"] as const) {
    const field = text(record[key]);
    if (field) out[key] = field;
  }
  return out;
}

function readStyle(value: unknown): ImportStyle {
  const record = isRecord(value) ? value : {};
  const out: ImportStyle = {};
  for (const key of ["answerLength", "answerTone", "answerLanguage"] as const) {
    const field = text(record[key]);
    if (field) out[key] = field;
  }
  for (const key of ["answerStructure", "answerEmoji"] as const) {
    if (typeof record[key] === "boolean") out[key] = record[key];
  }
  return out;
}

function readRefusal(record: Record<string, unknown>, fallback: string): string {
  return text(record.error) ?? fallback;
}

export function readPreviewOutcome(result: unknown, fallback: string): ImportPreviewOutcome {
  if (!isRecord(result)) return { kind: "refused", error: fallback };
  if (result.cancelled === true) return { kind: "cancelled" };
  const previewId = text(result.previewId);
  if (result.success !== true || !previewId) {
    return { kind: "refused", error: readRefusal(result, fallback) };
  }
  const loose = isRecord(result.looseConversations) ? result.looseConversations : {};
  const earliest = text(loose.earliest);
  const latest = text(loose.latest);
  const customInstructions = text(result.customInstructions);
  const leftOut = isRecord(result.leftOut) ? result.leftOut : {};
  return {
    kind: "ok",
    preview: {
      previewId,
      app: readImportApp(result.app),
      sorted: result.sorted === true,
      profile: readProfile(result.profile),
      style: readStyle(result.style),
      memories: readList(result.memories, readMemory),
      projects: readList(result.projects, readProject),
      ...(result.projectChatsUnknown === true ? { projectChatsUnknown: true as const } : {}),
      looseConversations: {
        count: count(loose.count),
        ...(earliest ? { earliest } : {}),
        ...(latest ? { latest } : {})
      },
      ...(customInstructions ? { customInstructions } : {}),
      skipped: count(result.skipped),
      leftOut: {
        images: count(leftOut.images),
        files: count(leftOut.files),
        chats: count(leftOut.chats)
      }
    }
  };
}

export function readCommitOutcome(result: unknown, fallback: string): ImportCommitOutcome {
  if (!isRecord(result)) return { kind: "refused", error: fallback };
  const batchId = text(result.batchId);
  if (result.success !== true || !batchId) {
    return { kind: "refused", error: readRefusal(result, fallback) };
  }
  const counts = isRecord(result.counts) ? result.counts : {};
  return {
    kind: "ok",
    committed: {
      batchId,
      counts: {
        memories: count(counts.memories),
        projects: count(counts.projects),
        files: count(counts.files),
        chats: count(counts.chats)
      },
      generalMemoryInactive: result.generalMemoryInactive === true,
      learning: result.learning === true
    }
  };
}

export function readImportStatus(result: unknown): ImportStatus {
  const record = isRecord(result) ? result : {};
  const batches = readList(record.batches, (entry): ImportBatch | null => {
    if (!isRecord(entry)) return null;
    const batchId = text(entry.batchId);
    if (!batchId) return null;
    const counts = isRecord(entry.counts) ? entry.counts : {};
    return {
      batchId,
      app: readImportApp(entry.app),
      createdAt: text(entry.createdAt) ?? "",
      counts: {
        memories: count(counts.memories),
        projects: count(counts.projects),
        chats: count(counts.chats)
      }
    };
  });
  const learning = isRecord(record.learning) ? record.learning : null;
  const learningId = learning ? text(learning.batchId) : undefined;
  return {
    batches,
    ...(learning && learningId
      ? {
          learning: {
            batchId: learningId,
            done: count(learning.done),
            total: count(learning.total)
          }
        }
      : {})
  };
}

function readKept(value: unknown): ImportUndoKept | undefined {
  if (!isRecord(value)) return undefined;
  const rows = (raw: unknown): Array<Record<string, unknown> & { id: string }> =>
    (Array.isArray(raw) ? raw : [])
      .filter(isRecord)
      .filter((row): row is Record<string, unknown> & { id: string } => Boolean(text(row.id)));
  const chats = rows(value.chats).map((row) => {
    const title = text(row.title);
    return { id: row.id, ...(title ? { title } : {}) };
  });
  const projects = rows(value.projects).map((row) => {
    const name = text(row.name);
    return { id: row.id, ...(name ? { name } : {}) };
  });
  return chats.length > 0 || projects.length > 0 ? { chats, projects } : undefined;
}

export function readUndoOutcome(result: unknown): ImportUndoOutcome {
  const record = isRecord(result) ? result : {};
  const removed = isRecord(record.removed) ? record.removed : {};
  const error = text(record.error);
  const kept = readKept(record.kept);
  return {
    success: record.success === true,
    removed: {
      memories: count(removed.memories),
      chats: count(removed.chats),
      projects: count(removed.projects)
    },
    ...(kept ? { kept } : {}),
    ...(error ? { error } : {})
  };
}

/** Memories that stay ticked the moment a preview opens: the runtime's own default. */
export function defaultKept(memories: readonly ImportMemory[]): Set<string> {
  return new Set(
    memories.filter((memory) => memory.defaultKeep && !memory.secret).map((m) => m.id)
  );
}
