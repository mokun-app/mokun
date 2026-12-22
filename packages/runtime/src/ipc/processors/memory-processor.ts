import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_MEMORY_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import { handleMemoryRecordAction } from "./memory-record-actions.js";
import { clearProjectKnowledgeIndex, projectKnowledgeStatus } from "./project-knowledge-status.js";

export interface MemoryProcessorContext {
  deps: IpcServerDeps;
  resolveMemoryWorkspaceHash(value?: string): string;
  broadcastState?: () => void;
}

export async function handleMemoryAction(
  context: MemoryProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_MEMORY_METHODS.has(method as IpcMethod)) return { handled: false };
  const records = await handleMemoryRecordAction(context, method, params);
  if (records) return records;
  const { deps } = context;

  switch (method) {
    case "getDocSyncStatus": {
      const state = deps.docsyncController.state;
      return {
        handled: true,
        result: {
          enabled: state.enabled,
          state: state.state,
          detected: state.detectedStack,
          synced: state.syncResult ?? [],
          errorMessage: state.errorMessage
        }
      };
    }

    case "syncDocSync": {
      const controller = deps.docsyncController;
      void controller.detect().then(() => controller.sync());
      return { handled: true, result: { success: true } };
    }

    case "getProjectKnowledgeStatus": {
      const { workspaceRoot } = (params ?? {}) as { workspaceRoot?: string };
      return { handled: true, result: await projectKnowledgeStatus(deps, workspaceRoot) };
    }

    case "clearProjectKnowledgeIndex": {
      const { rebuild } = (params ?? {}) as { rebuild?: boolean };
      const result = await clearProjectKnowledgeIndex(deps, rebuild === true);
      context.broadcastState?.();
      return { handled: true, result };
    }
  }

  return { handled: false };
}
