/**
 * Applying a reviewed selection through the existing owners: settings through
 * the settings update path, projects through the chat-project deps, memories
 * through `MemoryService`, conversations through the session store. Every
 * phase writes the ledger first, so an interrupted commit can be undone.
 */
import { randomUUID } from "node:crypto";
import path from "node:path";

import { withNormalizedPersonalization } from "../agent/personalization.js";
import { defaultSettings } from "../agent/theme-settings.js";
import type { AppSettings } from "../agent/theme-settings.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { writeImportedChat } from "./import-chat-write.js";
import type {
  ImportApp,
  ImportBundle,
  ImportedConversation,
  MemoryCandidate,
  ProfileProposal,
  StyleProposal
} from "./import-bundle.js";
import { projectFileDigests, putImportBatch, type ImportBatchRecord } from "./import-ledger.js";
import {
  resolveMemoryTarget,
  sharedChatRoot,
  writeImportedMemory,
  type MemoryDeps,
  type MemoryTarget
} from "./import-memory-write.js";
import { sharedImportSession, type ImportSession } from "./import-preview.js";
import {
  createImportedProject,
  type CreatedProject,
  type ProjectDeps
} from "./import-project-write.js";
import { cleanImportText } from "./import-text.js";

export type ChatChoice = "sidebar" | "searchable" | "none";

export interface CommitRequest {
  previewId: string;
  profile?: ProfileProposal;
  style?: StyleProposal;
  /** The kept memories, text possibly edited by the user. */
  memories: Array<{ id: string; text: string }>;
  projectIds: string[];
  chats: ChatChoice;
  /** The user ticked "remember my general chats": turns on memory in the Mokun Chat space. */
  rememberGeneralChats?: boolean;
  learn?: { provider: string; model: string };
}

export interface CommitCounts {
  memories: number;
  projects: number;
  files: number;
  chats: number;
}

export interface CommitResult {
  batchId: string;
  counts: CommitCounts;
  /** Memories of the Mokun Chat space were written but are not recalled until memory is on there. */
  generalMemoryInactive?: true;
  /** The background learning pass started. */
  learning?: true;
}

export type CommitDeps = MemoryDeps &
  ProjectDeps &
  Pick<
    IpcServerDeps,
    "configDir" | "getSettings" | "updateSettings" | "gatewayForProvider" | "listChatProjectRecords"
  >;

/** Display names of the sources; the project for loose chats carries one. */
const APP_NAMES: Record<ImportApp, string> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  copilot: "Copilot",
  "open-webui": "Open WebUI",
  librechat: "LibreChat",
  lmstudio: "LM Studio",
  other: "Imported"
};

const PROFILE_KEYS = ["preferredName", "aboutUser", "responseInstructions"] as const;
const STYLE_KEYS = [
  "answerLength",
  "answerTone",
  "answerStructure",
  "answerEmoji",
  "answerLanguage"
] as const;

function pickKeys<T extends object>(source: T | undefined, keys: readonly (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  for (const key of keys) if (source?.[key] !== undefined) out[key] = source[key];
  return out;
}

async function applySettings(deps: CommitDeps, request: CommitRequest): Promise<void> {
  const fields: Partial<AppSettings> = {
    ...pickKeys(request.profile, PROFILE_KEYS),
    ...pickKeys(request.style, STYLE_KEYS),
    ...(request.rememberGeneralChats === true ? { chatSpaceMemoryEnabled: true } : {})
  };
  if (Object.keys(fields).length === 0) return;
  if (!deps.getSettings || !deps.updateSettings) throw new Error("Settings are not available");
  const current = deps.getSettings({ scope: "global" });
  await deps.updateSettings(withNormalizedPersonalization({ ...current, ...fields }, current), {
    scope: "global"
  });
}

/** Memories the user kept, with the candidate each came from (the text is the user's, so it is cleaned again). */
function keptMemories(
  bundle: ImportBundle,
  kept: CommitRequest["memories"]
): Array<{ candidate: MemoryCandidate; text: string }> {
  const byId = new Map(bundle.memories.map((memory) => [memory.id, memory]));
  return kept.flatMap(({ id, text }) => {
    const candidate = byId.get(id);
    const clean = cleanImportText(text).trim();
    return candidate && clean ? [{ candidate, text: clean }] : [];
  });
}

interface Phase {
  deps: CommitDeps;
  configDir: string;
  record: ImportBatchRecord;
  bundle: ImportBundle;
  request: CommitRequest;
  counts: CommitCounts;
}

function stagingRoot(configDir: string): string {
  return path.join(configDir, "imports", "staging");
}

/** A project as the ledger keeps it, with the files it starts with. */
function ledgerProject(made: CreatedProject): ImportBatchRecord["projects"][number] {
  return {
    id: made.id,
    root: made.workspaceRoot,
    files: projectFileDigests(made.workspaceRoot)
  };
}

function createProjects(
  phase: Phase
): Map<string, { root: string; conversations: ImportedConversation[] }> {
  const { deps, record, bundle, request, counts } = phase;
  const created = new Map<string, { root: string; conversations: ImportedConversation[] }>();
  for (const project of bundle.projects.filter((p) => request.projectIds.includes(p.id))) {
    const made = createImportedProject(deps, project, stagingRoot(phase.configDir));
    record.projects.push(ledgerProject(made));
    created.set(project.id, { root: made.workspaceRoot, conversations: project.conversations });
    counts.projects++;
    counts.files += made.filesAttached;
    putImportBatch(phase.configDir, record);
  }
  if (request.chats !== "none" && bundle.conversations.length > 0) {
    const made = createImportedProject(
      deps,
      { name: APP_NAMES[bundle.app], files: [] },
      stagingRoot(phase.configDir)
    );
    record.projects.push(ledgerProject(made));
    created.set("", { root: made.workspaceRoot, conversations: bundle.conversations });
    putImportBatch(phase.configDir, record);
  }
  return created;
}

async function writeMemories(
  phase: Phase,
  projectRoots: Map<string, { root: string }>
): Promise<{ inactive: boolean; targets: Map<string, MemoryTarget> }> {
  const { deps, record, bundle, request, counts } = phase;
  const generalRoot = sharedChatRoot(deps);
  const targets = new Map<string, MemoryTarget>();
  let inactive = false;
  for (const { candidate, text } of keptMemories(bundle, request.memories)) {
    const projectRoot = candidate.projectId
      ? projectRoots.get(candidate.projectId)?.root
      : undefined;
    const root = projectRoot ?? generalRoot;
    const target = root ? (targets.get(root) ?? resolveMemoryTarget(deps, root)) : undefined;
    if (!target || !root) continue;
    targets.set(root, target);
    if (!projectRoot && !target.active) inactive = true;
    const id = await writeImportedMemory(target, {
      text,
      category: candidate.category,
      date: candidate.date,
      source: "user",
      app: bundle.app,
      batchId: record.batchId
    });
    if (!id) continue;
    record.memories.push({ id, root });
    counts.memories++;
  }
  putImportBatch(phase.configDir, record);
  return { inactive, targets };
}

function writeChats(
  phase: Phase,
  projects: Map<string, { root: string; conversations: ImportedConversation[] }>
): void {
  const { deps, record, bundle, request, counts } = phase;
  if (request.chats === "none") return;
  const settings = deps.getSettings?.({ scope: "global" }) ?? defaultSettings;
  let index = 0;
  for (const { root, conversations } of projects.values()) {
    for (const conversation of conversations) {
      index++;
      try {
        const id = writeImportedChat({
          conversation,
          root,
          app: bundle.app,
          batchId: record.batchId,
          index,
          archived: request.chats === "searchable",
          settings
        });
        if (id) {
          record.sessionIds.push(id);
          counts.chats++;
        }
      } catch (error) {
        noteSuppressedError("import-commit.writeChat", error, "best-effort");
      }
    }
  }
  putImportBatch(phase.configDir, record);
}

function startLearning(
  phase: Phase,
  session: ImportSession,
  projects: Map<string, { root: string; conversations: ImportedConversation[] }>,
  targets: Map<string, MemoryTarget>
): boolean {
  const { deps, record, bundle, request } = phase;
  const gateway = request.learn ? deps.gatewayForProvider?.(request.learn.provider) : undefined;
  if (!request.learn || !gateway) return false;
  const groups = [...projects.values()].flatMap(({ root, conversations }) => {
    const target = targets.get(root) ?? resolveMemoryTarget(deps, root);
    return target ? [{ target, conversations }] : [];
  });
  return session.learning.start({
    batchId: record.batchId,
    app: bundle.app,
    groups,
    gateway,
    modelId: request.learn.model,
    onCreated: (created) => {
      record.memories.push(created);
      putImportBatch(phase.configDir, record);
    },
    onFinished: () => putImportBatch(phase.configDir, record)
  });
}

export async function commitImport(
  deps: CommitDeps,
  request: CommitRequest,
  session: ImportSession = sharedImportSession()
): Promise<CommitResult> {
  const stored = session.get(request.previewId);
  if (!stored) throw new Error("This import preview has expired");
  if (!deps.configDir) throw new Error("Data folder not available");
  const record: ImportBatchRecord = {
    batchId: `imp${randomUUID().replace(/-/g, "").slice(0, 12)}`,
    app: stored.bundle.app,
    createdAt: new Date().toISOString(),
    memories: [],
    projects: [],
    sessionIds: []
  };
  const counts: CommitCounts = { memories: 0, projects: 0, files: 0, chats: 0 };
  const phase: Phase = {
    deps,
    configDir: deps.configDir,
    record,
    bundle: stored.bundle,
    request,
    counts
  };
  putImportBatch(deps.configDir, record);
  await applySettings(deps, request);
  const projects = createProjects(phase);
  const { inactive, targets } = await writeMemories(phase, projects);
  writeChats(phase, projects);
  const learning = startLearning(phase, session, projects, targets);
  session.drop(request.previewId);
  return {
    batchId: record.batchId,
    counts,
    ...(inactive ? { generalMemoryInactive: true as const } : {}),
    ...(learning ? { learning: true as const } : {})
  };
}
