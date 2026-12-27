/**
 * Reviewing before storing: a source is read into a bundle, optionally sorted,
 * kept in runtime memory under a `previewId` and described to the client
 * without its conversation texts. Committing consumes the preview.
 */
import { randomUUID } from "node:crypto";

import type { ProviderGateway } from "../models/provider-types.js";
import {
  leftOutOf,
  type ImportApp,
  type ImportBundle,
  type ImportedConversation,
  type LeftOutCounts,
  type MemoryCandidate,
  type ProfileProposal,
  type StyleProposal
} from "./import-bundle.js";
import { ImportLearning } from "./import-learn.js";
import { readImport, type ImportSource } from "./import-read.js";
import { sortImport } from "./import-sort.js";

/** Previews held at once; the oldest is dropped for a new one. @provenance cap */
const MAX_PREVIEWS = 3;

export interface ImportProjectSummary {
  id: string;
  name: string;
  /** The export has no name for it: the client says so, and that it can be renamed. */
  nameFromChat?: true;
  hasInstructions: boolean;
  fileCount: number;
  conversationCount: number;
}

export interface ImportPreview {
  previewId: string;
  app: ImportApp;
  /** True only when the sorting pass covered every memory. */
  sorted: boolean;
  profile?: ProfileProposal;
  style?: StyleProposal;
  memories: MemoryCandidate[];
  projects: ImportProjectSummary[];
  /** The export does not say which chat belongs to which project, so every chat is a loose one. */
  projectChatsUnknown?: true;
  looseConversations: { count: number; earliest?: string; latest?: string };
  /** What the source stored as its standing instructions, verbatim. */
  customInstructions?: string;
  /** Items the adapters could not read. */
  skipped: number;
  /** What the export holds that does not come along; absent when nothing is left behind. */
  leftOut?: LeftOutCounts;
}

export interface StoredPreview {
  previewId: string;
  bundle: ImportBundle;
}

/** What one runtime keeps between `previewImport` and `commitImport`, plus the running learning pass. */
export class ImportSession {
  readonly learning = new ImportLearning();
  private readonly previews = new Map<string, StoredPreview>();

  put(bundle: ImportBundle): StoredPreview {
    const stored = { previewId: `pv-${randomUUID()}`, bundle };
    this.previews.set(stored.previewId, stored);
    for (const oldest of [...this.previews.keys()].slice(0, -MAX_PREVIEWS)) {
      this.previews.delete(oldest);
    }
    return stored;
  }

  get(previewId: string): StoredPreview | undefined {
    return this.previews.get(previewId);
  }

  drop(previewId: string): void {
    this.previews.delete(previewId);
  }
}

let sharedSession: ImportSession | undefined;

/** The runtime's one import session (previews and the learning pass belong to the process, not to a chat). */
export function sharedImportSession(): ImportSession {
  return (sharedSession ??= new ImportSession());
}

/** The learning pass an import left running in the background. */
export function importLearningUnderway(): boolean {
  return sharedSession?.learning.status() !== undefined;
}

function isoRange(conversations: readonly ImportedConversation[]): {
  earliest?: string;
  latest?: string;
} {
  const times = conversations.flatMap((c) => [c.createdAt, c.updatedAt]).filter((t) => t > 0);
  if (times.length === 0) return {};
  return {
    earliest: new Date(Math.min(...times)).toISOString(),
    latest: new Date(Math.max(...times)).toISOString()
  };
}

export function describePreview(
  stored: StoredPreview,
  sorted: boolean,
  proposals: { profile?: ProfileProposal; style?: StyleProposal }
): ImportPreview {
  const { bundle, previewId } = stored;
  const leftOut = leftOutOf(bundle);
  return {
    previewId,
    app: bundle.app,
    sorted,
    ...(proposals.profile ? { profile: proposals.profile } : {}),
    ...(proposals.style ? { style: proposals.style } : {}),
    memories: bundle.memories,
    projects: bundle.projects.map((project) => ({
      id: project.id,
      name: project.name,
      ...(project.nameFromChat ? { nameFromChat: true as const } : {}),
      hasInstructions: Boolean(project.instructions),
      fileCount: project.files.length,
      conversationCount: project.conversations.length
    })),
    ...(bundle.projectChatsUnknown ? { projectChatsUnknown: true as const } : {}),
    looseConversations: {
      count: bundle.conversations.length,
      ...isoRange(bundle.conversations)
    },
    ...(bundle.customInstructions ? { customInstructions: bundle.customInstructions } : {}),
    skipped: bundle.skipped,
    ...(leftOut ? { leftOut } : {})
  };
}

export interface PreviewRequest {
  source: ImportSource;
  sort: boolean;
  gateway?: Pick<ProviderGateway, "streamChatCompletion"> | undefined;
  modelId?: string | undefined;
}

export async function createPreview(
  session: ImportSession,
  request: PreviewRequest
): Promise<ImportPreview> {
  const bundle = readImport(request.source);
  const result = await sortImport({
    memories: bundle.memories,
    ...(request.sort ? { gateway: request.gateway, modelId: request.modelId } : {})
  });
  bundle.memories = result.memories;
  // What the source itself stated outranks what the model read between the lines.
  const profile = { ...result.profile, ...bundle.profile };
  const style = { ...result.style, ...bundle.style };
  if (Object.keys(profile).length > 0) bundle.profile = profile;
  if (Object.keys(style).length > 0) bundle.style = style;
  const stored = session.put(bundle);
  return describePreview(stored, result.sorted, {
    ...(bundle.profile ? { profile: bundle.profile } : {}),
    ...(bundle.style ? { style: bundle.style } : {})
  });
}
