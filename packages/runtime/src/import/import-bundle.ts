/**
 * The normalized shape every import adapter produces: what another assistant
 * knew about the user (memories, profile, answer style), its projects and its
 * chats. Nothing here is stored yet — a bundle is reviewed first
 * (`import-session.ts`) and only the selection is committed.
 */
import type { MemoryCategory } from "../memory/types.js";
import type { AnswerLength, AnswerTone } from "../agent/theme-settings.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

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

export interface MemoryCandidate {
  /** Stable inside one bundle (`m1`, `m2`, …); the client echoes it back on commit. */
  id: string;
  text: string;
  /** A project the source filed it under; absent for what it knew about the user in general. */
  projectId?: string;
  /** ISO date the source recorded it, when it said so. */
  date?: string;
  category?: MemoryCategory;
  flags: {
    /** The text changed under secret redaction: it never stays by default. */
    secret: boolean;
    /** A plan whose date is over (the sort pass says so). */
    past: boolean;
    /** Id of a newer candidate that says the opposite. */
    supersededBy?: string;
  };
  defaultKeep: boolean;
}

/** The profile fields of `PersonalizationSettings`; only what the source states. */
export interface ProfileProposal {
  preferredName?: string;
  aboutUser?: string;
  responseInstructions?: string;
}

/** The answer-style fields of `PersonalizationSettings`; only what the source states. */
export interface StyleProposal {
  answerLength?: AnswerLength;
  answerTone?: AnswerTone;
  answerStructure?: boolean;
  answerEmoji?: boolean;
  answerLanguage?: string;
}

export interface ImportedMessage {
  role: "user" | "assistant";
  text: string;
  /** Epoch milliseconds. */
  createdAt: number;
}

export interface ImportedConversation {
  id: string;
  title: string;
  /** Epoch milliseconds. */
  createdAt: number;
  updatedAt: number;
  messages: ImportedMessage[];
}

export interface ImportedProjectFile {
  name: string;
  /** Inline content (an export that carries the file in its JSON). */
  text?: string;
  /** A file on this machine the user picked. */
  path?: string;
}

export interface ImportedProject {
  id: string;
  name: string;
  instructions?: string;
  files: ImportedProjectFile[];
  conversations: ImportedConversation[];
}

export interface ImportBundle {
  app: ImportApp;
  profile?: ProfileProposal;
  style?: StyleProposal;
  memories: MemoryCandidate[];
  projects: ImportedProject[];
  /** Conversations that belong to no project. */
  conversations: ImportedConversation[];
  /** What the source stored as its standing instructions, verbatim. */
  customInstructions?: string;
  /** Items the adapters could not read and left out. */
  skipped: number;
}

export function emptyBundle(app: ImportApp): ImportBundle {
  return { app, memories: [], projects: [], conversations: [], skipped: 0 };
}

/** A conversation without a single message is not worth a chat. */
export function hasMessages(conversation: ImportedConversation): boolean {
  return conversation.messages.length > 0;
}

/** Run one item's reader; an item that throws is counted as skipped and never stops the import. */
export function readItem<T>(bundle: ImportBundle, site: string, read: () => T): T | undefined {
  try {
    return read();
  } catch (error) {
    noteSuppressedError(site, error, "best-effort");
    bundle.skipped++;
    return undefined;
  }
}
