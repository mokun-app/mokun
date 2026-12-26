import { existsSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { deleteSession, deleteSessionsForWorkspace } from "./session-store-delete.js";
import { canonicalizeSessionWorkspace } from "../tools/workspace-write/session-workspace-scope.js";
import { localEngine } from "../local-engine/local-engine.js";
import type { MemoryService } from "../memory/memory-service.js";
import { projectStateDir } from "../project-state/project-state-dir.js";
import {
  CHAT_GENERATED_IMAGES_FOLDER,
  chatGeneratedImagesDirIn
} from "../tools/chat-generated-images.js";
import {
  CHATS_DIR,
  CHAT_PROJECT_FOLDERS_DIR,
  CHAT_PROJECT_INDEX_FILE,
  CHAT_PROJECT_INDEX_READABLE_VERSIONS,
  CHAT_PROJECT_MANIFEST,
  CHAT_PROJECTS_DIR,
  isChatProjectIdentity
} from "../workspace/chat-session-layout.js";

interface ProjectDeletionOptions {
  configDir: string;
  workspaceRoot: string;
  projectId?: string;
  workspaceHash: string;
  memoryService: Pick<MemoryService, "deleteWorkspaceMemories"> | null | undefined;
  onSessionDeleted?: (id: string) => void;
}

function managedProjectsRoot(configDir: string): string {
  return path.join(path.resolve(configDir), CHAT_PROJECTS_DIR, CHAT_PROJECT_FOLDERS_DIR);
}

/** A deleted chat leaves no engine state and no trace folder. */
function forgetProjectChat(configDir: string, id: string): void {
  void localEngine().forgetChat(id);
  rmSync(path.join(configDir, "traces", id.replace(/[^A-Za-z0-9._-]/g, "_")), {
    recursive: true,
    force: true
  });
}

/** Remove a validated project folder and the state kept for it and its chats. */
function removeProjectTree(root: string, configDir: string): void {
  const stateDirs = chatProjectStateDirs(root, configDir);
  rmSync(root, { recursive: true, force: true });
  for (const dir of stateDirs) rmSync(dir, { recursive: true, force: true });
}

/** Runtime owns cleanup; the Swift store commits its index only after this succeeds. */
export async function deleteChatProjectData(
  options: ProjectDeletionOptions
): Promise<{ deletedSessionIds: string[] }> {
  const { configDir, workspaceHash, memoryService, onSessionDeleted } = options;
  const root = path.resolve(options.workspaceRoot);
  const originalFolder = existsSync(root) ? statSync(root) : undefined;
  const projectsRoot = managedProjectsRoot(configDir);
  if (path.dirname(root) !== projectsRoot)
    throw new Error("Only managed chat projects can be deleted");
  // Check both lexical and real parents: a project-folder symlink must not grant deletion elsewhere.
  if (existsSync(root) && path.dirname(realpathSync(root)) !== realpathSync(projectsRoot)) {
    throw new Error("Project path resolves outside the managed projects directory");
  }
  const index: unknown = JSON.parse(
    readFileSync(path.join(configDir, CHAT_PROJECTS_DIR, CHAT_PROJECT_INDEX_FILE), "utf8")
  );
  if (
    !index ||
    typeof index !== "object" ||
    !("projects" in index) ||
    !Array.isArray(index.projects) ||
    ("schemaVersion" in index &&
      !(
        typeof index.schemaVersion === "number" &&
        CHAT_PROJECT_INDEX_READABLE_VERSIONS.includes(index.schemaVersion)
      ))
  ) {
    throw new Error("Cannot validate the projects index before deletion");
  }
  const projects: unknown[] = index.projects;
  if (!projects.every(isChatProjectIdentity))
    throw new Error("Invalid project identities in the index");
  const project = projects.find((entry) => path.resolve(entry.rootPath) === root);
  if (
    !project ||
    project.id === "default-chat" ||
    (options.projectId !== undefined && options.projectId !== project.id)
  ) {
    throw new Error("Project identity does not match the deletion request");
  }
  if (index.projects.length <= 1) throw new Error("Cannot delete the only remaining project");
  const manifestPath = path.join(root, CHAT_PROJECT_MANIFEST);
  if (existsSync(manifestPath)) {
    const manifest: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (
      !manifest ||
      typeof manifest !== "object" ||
      !("id" in manifest) ||
      manifest.id !== project.id
    ) {
      throw new Error("Project folder identity changed; deletion was not applied");
    }
  }
  if (!memoryService)
    throw new Error("Memory service is unavailable; project deletion was not started");
  // Everything that can still refuse (a chat changed mid-delete, a replaced
  // folder) runs before the irreversible memory delete and the folder removal;
  // each session's trace folder goes with its session, after that session's checks.
  const deletedSessionIds = await deleteSessionsForWorkspace(root, {
    cleanup: (id) => forgetProjectChat(configDir, id),
    ...(onSessionDeleted ? { onDeleted: onSessionDeleted } : {})
  });
  if (existsSync(root)) {
    const currentFolder = statSync(root);
    if (
      !originalFolder ||
      currentFolder.ino !== originalFolder.ino ||
      currentFolder.dev !== originalFolder.dev
    ) {
      throw new Error("Project folder changed during deletion; refresh before retrying");
    }
  }
  // Errors propagate. A partial deletion keeps the index entry available for an idempotent retry.
  memoryService.deleteWorkspaceMemories(workspaceHash);
  removeProjectTree(root, configDir);
  return { deletedSessionIds };
}

/** Project uploads and memories are shared; only session-scoped trees belong to this delete. */
export async function deleteChatSessionData(options: {
  id: string;
  configDir: string;
  sessionsDir: string;
  assertCanDelete: () => void;
  /**
   * Runs once every refusal check passed (files validated, nothing appeared or
   * changed), right before anything is removed — e.g. stop the chat's run and
   * drop its live scope. A refused delete never ran it.
   */
  onCommit?: () => void;
}) {
  options.assertCanDelete();
  return deleteSession(options.id, {
    extraDirs: [options.sessionsDir],
    cleanup: (records) => {
      const roots = records.flatMap((record) =>
        record.workspaceRoot ? [record.workspaceRoot] : []
      );
      const trees = resolveChatSessionTrees(options.configDir, options.id, roots);
      options.onCommit?.();
      removeChatSessionTrees(trees, options.configDir);
      void localEngine().forgetChat(options.id);
    }
  });
}

/**
 * The session-scoped trees of one chat: its trace folder and, for every
 * managed chat project root it lived in, `chats/<id>/`. Every target is
 * validated before any is removed — real-path containment also rejects a
 * replaced `chats/` ancestor pointing at another workspace. Roots outside the
 * managed chat folders (code workspaces) contribute nothing.
 */
export function resolveChatSessionTrees(
  configDir: string,
  sessionId: string,
  workspaceRoots: readonly string[]
): string[] {
  const configRoot = canonicalizeSessionWorkspace(configDir);
  const managedRoots = ["Chat Projects", "Chat Workspace"].map((name) =>
    path.join(configRoot, name)
  );
  const targets = [
    path.join(configRoot, "traces", sessionId),
    chatGeneratedImagesDirIn(configRoot, sessionId)
  ];
  for (const workspaceRoot of workspaceRoots) {
    // Same canonical form as `configRoot`, or a symlinked config dir skips every root.
    const root = canonicalizeSessionWorkspace(workspaceRoot);
    if (!managedRoots.some((base) => root === base || root.startsWith(base + path.sep))) continue;
    const target = path.join(root, "chats", sessionId);
    if (existsSync(target)) {
      if (
        realpathSync(target) !== path.join(realpathSync(root), "chats", sessionId) ||
        !managedRoots.some(
          (base) =>
            existsSync(base) &&
            (realpathSync(root) === realpathSync(base) ||
              realpathSync(root).startsWith(realpathSync(base) + path.sep))
        )
      ) {
        throw new Error("Session deliverables resolve outside their managed scope");
      }
    }
    targets.push(target);
  }
  for (const folder of ["traces", CHAT_GENERATED_IMAGES_FOLDER]) {
    const folderRoot = path.join(configRoot, folder);
    if (
      existsSync(folderRoot) &&
      realpathSync(folderRoot) !== path.join(realpathSync(configRoot), folder)
    ) {
      throw new Error(`Session ${folder} resolve outside their managed scope`);
    }
  }
  return [...new Set(targets)];
}

/**
 * Remove trees from {@link resolveChatSessionTrees} (validated as whole first)
 * together with the project state (checkpoints, snapshots) kept for each.
 */
export function removeChatSessionTrees(targets: readonly string[], configDir: string): void {
  for (const target of targets) {
    const state = projectStateDir(target, configDir);
    rmSync(target, { recursive: true, force: true });
    rmSync(state, { recursive: true, force: true });
  }
}

/** The project state of a chat project folder and of every chat session folder in it, as they are now. */
function chatProjectStateDirs(root: string, configDir: string): string[] {
  const chats = path.join(root, CHATS_DIR);
  const sessions = existsSync(chats)
    ? readdirSync(chats, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    : [];
  return [root, ...sessions.map((entry) => path.join(chats, entry.name))].map((dir) =>
    projectStateDir(dir, configDir)
  );
}
