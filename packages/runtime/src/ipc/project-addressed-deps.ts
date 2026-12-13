import type { MemoryService } from "../memory/memory-service.js";
import type { ProjectKnowledgeSource } from "../project-knowledge/project-knowledge-types.js";

/** One project's persistent memory: its scope hash, and the service unless memory is off there. */
export interface IpcProjectMemory {
  memoryService: MemoryService | null;
  workspaceHash: string;
}

/**
 * What a project page reads or edits about ONE project. The `…For` hooks take
 * the root a client named and answer `undefined` for one that is not a project
 * this runtime may address (the caller then uses the focused chat's, as it
 * does without a root); a project no chat has opened yet is built on demand.
 */
export interface IpcProjectAddressedDeps {
  /** The memory of the named project (the focused chat's is `memoryService` / `workspaceHash`). */
  projectMemoryFor?: (workspaceRoot: string) => IpcProjectMemory | undefined;
  /** The folders the index keeps fresh right now (project docs, working folders, the repo), or the named project's own. */
  getProjectKnowledgeSources?: (
    workspaceRoot?: string
  ) => ProjectKnowledgeSource[] | Promise<ProjectKnowledgeSource[]>;
  /** The "Search documents" switch of the project named by `workspaceRoot`, else of the focused chat's. */
  getProjectKnowledgeEnabled?: (workspaceRoot?: string) => boolean;
  /** Rebuild workspace summary after GUI-side project context changes; `workspaceRoot` limits it to that project. */
  refreshWorkspaceSummary?: (workspaceRoot?: string) => Promise<string> | string;
}
