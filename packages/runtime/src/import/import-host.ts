import type { MemoryService } from "../memory/memory-service.js";
import type { ProviderGateway } from "../models/provider-types.js";
import type { OpenAICompatibleGateway } from "../provider/openai-compatible-gateway.js";
import type { DeleteSessionResult } from "../sessions/session-store-delete.js";
import type { AppSettings } from "../settings/app-settings.js";

/**
 * What an import asks of the app it runs in: its data folder, settings,
 * memory, chat projects and the removal of what an undo takes back. The
 * transport passes its own deps; a member it lacks makes that part of the
 * import unavailable, never a crash.
 */
export interface ImportHost {
  configDir?: string;
  workspaceHash?: string;
  memoryService?: MemoryService | null;
  /** Memory of the project at `workspaceRoot`, or undefined when it is not one this runtime addresses. */
  projectMemoryFor?: (
    workspaceRoot: string
  ) => { memoryService: MemoryService | null; workspaceHash: string } | undefined;
  getSettings?: (options?: { scope?: "global" | "project" }) => AppSettings;
  changeSettings?: (change: (current: AppSettings) => AppSettings) => Promise<void>;
  gatewayForProvider?: (provider: string) => ProviderGateway | OpenAICompatibleGateway;
  listChatProjectRecords?: () => unknown[];
  createChatProject?: (input: { name: string; summary?: string }) => {
    id: string;
    name: string;
    workspaceRoot: string;
  };
  updateChatProject?: (input: { id: string; instructions?: string }) => unknown;
  attachChatProjectDocument?: (input: { id: string; path: string; filename?: string }) => {
    success: boolean;
    document?: unknown;
    error?: string;
  };
  deleteSession?: (id: string) => Promise<DeleteSessionResult>;
  deleteProject?: (params: {
    workspaceRoot: string;
    projectId?: string;
  }) => Promise<{ deletedSessionIds: string[] }>;
}
