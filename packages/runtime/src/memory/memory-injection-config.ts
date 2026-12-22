import { type MemoryService } from "./memory-service.js";
import { DEFAULT_INJECTION_MIN_CONFIDENCE } from "./types.js";
import { normalizeWorkspaceHashes } from "./workspace-scope.js";
import type { MemoryIndex } from "./memory-index.js";

/** Configuration for memory injection into context. */
export interface MemoryInjectionConfig {
  /** The memory service instance. */
  memoryService: MemoryService;
  /** Workspace hash to scope memories. */
  workspaceHash: string;
  /** Explicitly linked workspace hashes, read-only; the workspace reads nothing else. */
  workspaceHashes?: string[];
  /**
   * Optional labels for foreign workspace hashes (linked chat projects).
   * Used only for provenance tags in the injection message.
   */
  workspaceLabels?: Record<string, string>;
  /**
   * Token budget for memory injection at the default window (default 2000);
   * the submit's snapshot scales it with the live prompt budget
   * ({@link MemoryContextInjector.buildInjectionMessage}).
   */
  maxTokens?: number;
  /** Minimum confidence threshold (default {@link DEFAULT_INJECTION_MIN_CONFIDENCE}). */
  minConfidence?: number;
  /** Maximum number of memories to inject (default 10). */
  maxMemories?: number;
}

export type ResolvedMemoryInjectionConfig = {
  memoryService: MemoryService;
  workspaceHash: string;
  workspaceHashes: string[];
  workspaceLabels: Record<string, string>;
  maxTokens: number;
  minConfidence: number;
  maxMemories: number;
  /** Off = inject nothing (`setEnabled`). */
  enabled: boolean;
};

/** Result of a memory injection operation. */
export interface MemoryInjectionResult {
  success: boolean;
  systemMessage?: string;
  memoryCount: number;
  tokenEstimate: number;
  categoriesIncluded: string[];
  /** Topics of everything the workspace stores, when it stores more than a request shows. */
  index?: MemoryIndex;
  error?: string;
}

/** One user submit's memory preparation — query and identity together. */
export interface MemorySubmitPrepareInput {
  query?: string;
  submitKey?: string;
  gated?: boolean;
}

export type MemoryPrepareOutcome = "prepared" | "gated" | "reused";

export function resolveMemoryInjectionConfig(
  config: MemoryInjectionConfig
): ResolvedMemoryInjectionConfig {
  const workspaceHashes = normalizeWorkspaceHashes(config.workspaceHash, config.workspaceHashes);
  return {
    memoryService: config.memoryService,
    workspaceHash: config.workspaceHash,
    workspaceHashes,
    workspaceLabels: { ...(config.workspaceLabels ?? {}) },
    maxTokens: config.maxTokens ?? 2000,
    minConfidence: config.minConfidence ?? DEFAULT_INJECTION_MIN_CONFIDENCE,
    maxMemories: config.maxMemories ?? 10,
    enabled: true
  };
}

/**
 * One conversation's project scope over the shared retrieval config: a runtime
 * serving chats of several projects gives each its own memory workspace,
 * linked workspaces, labels and on/off switch (`setProjectScope`).
 */
export interface MemoryProjectScope {
  workspaceHash: string;
  workspaceHashes: string[];
  workspaceLabels: Record<string, string>;
  enabled: boolean;
}

/** The injection result of a submit that retrieves nothing. */
export const emptyInjection = (): MemoryInjectionResult => ({
  success: true,
  memoryCount: 0,
  tokenEstimate: 0,
  categoriesIncluded: []
});
