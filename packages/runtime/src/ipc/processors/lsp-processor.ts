import { listLspServerStatus } from "../../lsp/catalog.js";
import { installLspServer } from "../../lsp/installer.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_LSP_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";

export interface LspProcessorContext {
  deps: IpcServerDeps;
}

export async function handleLspAction(
  context: LspProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_LSP_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;

  switch (method) {
    case "listLspServers":
      return {
        handled: true,
        result: { servers: listLspServerStatus(deps.workspaceRoot) }
      };

    case "installLspServer": {
      const { id } = (params ?? {}) as { id?: string };
      if (!id?.trim()) {
        return {
          handled: true,
          result: { success: false, serverId: "", message: "id is required" }
        };
      }
      return {
        handled: true,
        result: await installLspServer(id.trim(), deps.workspaceRoot)
      };
    }
  }

  return { handled: false };
}
