import { listMcpConnectorCatalog } from "../../mcp/connector-catalog.js";
import { callMcpAppTool, resolveMcpAppView } from "../../mcp/mcp-app-view.js";
import {
  probeMcpServer,
  type McpProbeTarget,
  type McpStdioProbeTarget
} from "../../mcp/mcp-preflight.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcSwitchScope } from "../../contracts/switch-wire.js";
import { IPC_MCP_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";

export interface McpProcessorContext {
  deps: IpcServerDeps;
}

/** Calls that add a server: typed config or a bundle. */
async function handleMcpInstallAction(
  deps: Pick<
    IpcServerDeps,
    "addMcpServer" | "addMcpServerGlobal" | "installMcpBundle" | "previewMcpBundle"
  >,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  switch (method) {
    case "addMcpServer": {
      const { json, waitForAttach, workspaceRoot, scope } = params as {
        json: string;
        waitForAttach?: boolean;
        workspaceRoot?: string;
        scope?: IpcSwitchScope;
      };
      if (!deps.addMcpServer) throw new Error("addMcpServer not available");
      await deps.addMcpServer(json, waitForAttach !== false, workspaceRoot, scope);
      return { handled: true, result: { success: true } };
    }

    case "addMcpServerGlobal": {
      const { json, waitForAttach } = params as { json: string; waitForAttach?: boolean };
      if (!deps.addMcpServerGlobal) throw new Error("addMcpServerGlobal not available");
      await deps.addMcpServerGlobal(json, waitForAttach !== false);
      return { handled: true, result: { success: true } };
    }

    case "previewMcpBundle": {
      const { archivePath } = params as { archivePath: string };
      if (!deps.previewMcpBundle) throw new Error("previewMcpBundle not available");
      return { handled: true, result: deps.previewMcpBundle(archivePath) };
    }

    case "installMcpBundle": {
      const { archivePath, expectedDigest, userConfig, waitForAttach, workspaceRoot, scope } =
        params as {
          archivePath: string;
          expectedDigest: string;
          userConfig?: Record<string, unknown>;
          waitForAttach?: boolean;
          workspaceRoot?: string;
          scope?: IpcSwitchScope;
        };
      if (!deps.installMcpBundle || !deps.addMcpServer) {
        throw new Error("installMcpBundle not available");
      }
      const installed = await deps.installMcpBundle({
        archivePath,
        expectedDigest,
        userConfig: userConfig ?? {}
      });
      await deps.addMcpServer(installed.serverJson, waitForAttach !== false, workspaceRoot, scope);
      return { handled: true, result: { success: true, name: installed.name } };
    }
  }

  return { handled: false };
}

/** Calls that change a configured server: each acts on the named chat project, else the host's active workspace. */
async function handleMcpConfigAction(
  deps: Pick<
    IpcServerDeps,
    | "reconnectMcpServer"
    | "removeMcpServer"
    | "setMcpDisabledTools"
    | "toggleMcpServer"
    | "updateMcpServer"
  >,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  switch (method) {
    case "toggleMcpServer": {
      const { name, enabled, workspaceRoot, scope } = params as {
        name: string;
        enabled: boolean;
        workspaceRoot?: string;
        scope?: IpcSwitchScope;
      };
      if (!deps.toggleMcpServer) throw new Error("toggleMcpServer not available");
      await deps.toggleMcpServer(name, enabled, scope, workspaceRoot);
      return { handled: true, result: { success: true } };
    }

    case "reconnectMcpServer": {
      const { name, workspaceRoot } = params as { name: string; workspaceRoot?: string };
      if (!deps.reconnectMcpServer) throw new Error("reconnectMcpServer not available");
      const result = await deps.reconnectMcpServer(name, workspaceRoot);
      return { handled: true, result };
    }

    case "updateMcpServer": {
      const { name, json, scope, workspaceRoot } = params as {
        name: string;
        json: string;
        scope?: "global" | "project";
        workspaceRoot?: string;
      };
      if (!deps.updateMcpServer) throw new Error("updateMcpServer not available");
      const stored = await deps.updateMcpServer(name, json, scope, workspaceRoot);
      return { handled: true, result: { success: true, ...stored } };
    }

    case "removeMcpServer": {
      const { name, workspaceRoot } = params as { name: string; workspaceRoot?: string };
      if (!deps.removeMcpServer) throw new Error("removeMcpServer not available");
      await deps.removeMcpServer(name, workspaceRoot);
      return { handled: true, result: { success: true } };
    }

    case "setMcpDisabledTools": {
      const { name, disabledTools, workspaceRoot } = params as {
        name: string;
        disabledTools?: string[];
        workspaceRoot?: string;
      };
      if (!deps.setMcpDisabledTools) throw new Error("setMcpDisabledTools not available");
      await deps.setMcpDisabledTools(
        name,
        Array.isArray(disabledTools) ? disabledTools.map((tool) => String(tool)) : [],
        workspaceRoot
      );
      return { handled: true, result: { success: true } };
    }
  }

  return { handled: false };
}

/** The folder and switch level a server listing is asked for. */
function serverListOptions(params: unknown): { workspaceRoot?: string; scope?: IpcSwitchScope } {
  const { workspaceRoot, scope } = (params ?? {}) as {
    workspaceRoot?: string;
    scope?: IpcSwitchScope;
  };
  return {
    ...(typeof workspaceRoot === "string" && workspaceRoot ? { workspaceRoot } : {}),
    ...(scope === "global" || scope === "project" ? { scope } : {})
  };
}

async function configuredServers(deps: Pick<IpcServerDeps, "listMcpServers">, params: unknown) {
  const options = serverListOptions(params);
  return deps.listMcpServers
    ? await deps.listMcpServers(Object.keys(options).length > 0 ? options : undefined)
    : { servers: [] };
}

async function connectorCatalogAction(
  deps: Pick<IpcServerDeps, "listMcpServers">,
  params: unknown
): Promise<IpcActionResult> {
  const { servers } = await configuredServers(deps, params);
  return { handled: true, result: listMcpConnectorCatalog(servers) };
}

async function listMcpServersAction(
  deps: Pick<IpcServerDeps, "listMcpServers" | "switchesOf">,
  params: unknown
): Promise<IpcActionResult> {
  const options = serverListOptions(params);
  const switches = deps.switchesOf?.(options.workspaceRoot, options.scope);
  const listed = await configuredServers(deps, params);
  return { handled: true, result: switches ? { ...listed, switches } : listed };
}

async function mcpAppViewAction(
  deps: Pick<IpcServerDeps, "mcpAppHost" | "store">,
  params: unknown
): Promise<IpcActionResult> {
  const { toolCallId, theme } = params as { toolCallId: string; theme?: "light" | "dark" };
  if (!deps.mcpAppHost) {
    return {
      handled: true,
      result: { success: false, code: "unavailable", error: "MCP Apps are not hosted here." }
    };
  }
  return {
    handled: true,
    result: await resolveMcpAppView({
      host: deps.mcpAppHost,
      messages: deps.store.getState().messages,
      toolCallId,
      sessionId: deps.store.getState().sessionId,
      ...(theme ? { theme } : {})
    })
  };
}

async function mcpAppToolAction(
  deps: Pick<IpcServerDeps, "mcpAppHost" | "store">,
  params: unknown
): Promise<IpcActionResult> {
  const {
    toolCallId,
    name,
    arguments: args
  } = params as {
    toolCallId: string;
    name: string;
    arguments?: unknown;
  };
  if (!deps.mcpAppHost) {
    return {
      handled: true,
      result: { success: false, code: "unavailable", error: "MCP Apps are not hosted here." }
    };
  }
  return {
    handled: true,
    result: await callMcpAppTool({
      host: deps.mcpAppHost,
      messages: deps.store.getState().messages,
      toolCallId,
      sessionId: deps.store.getState().sessionId,
      name,
      arguments: args
    })
  };
}

/** A cloned repository's servers wait for the user: list, trust or block them. */
async function handleMcpProjectTrustAction(
  deps: Pick<
    IpcServerDeps,
    "blockMcpProjectServer" | "getPendingMcpProjectServers" | "trustMcpProjectServer"
  >,
  method: "getPendingMcpProjectServers" | "trustMcpProjectServer" | "blockMcpProjectServer",
  params: unknown
): Promise<IpcActionResult> {
  switch (method) {
    case "getPendingMcpProjectServers": {
      if (!deps.getPendingMcpProjectServers) {
        return { handled: true, result: { pending: [] } };
      }
      const { workspaceRoot } = (params ?? {}) as { workspaceRoot?: string };
      return {
        handled: true,
        result: await deps.getPendingMcpProjectServers(
          typeof workspaceRoot === "string" && workspaceRoot ? { workspaceRoot } : undefined
        )
      };
    }

    case "trustMcpProjectServer": {
      const { name, launchDigest, workspaceRoot } = params as {
        name: string;
        launchDigest: string;
        workspaceRoot?: string;
      };
      if (!deps.trustMcpProjectServer) throw new Error("trustMcpProjectServer not available");
      await deps.trustMcpProjectServer(name, launchDigest, workspaceRoot);
      return { handled: true, result: { success: true } };
    }

    case "blockMcpProjectServer": {
      const { name, workspaceRoot } = params as { name: string; workspaceRoot?: string };
      if (!deps.blockMcpProjectServer) throw new Error("blockMcpProjectServer not available");
      await deps.blockMcpProjectServer(name, workspaceRoot);
      return { handled: true, result: { success: true } };
    }
  }
}

async function probeServerAction(
  deps: Pick<IpcServerDeps, "resolveMcpProbeTarget">,
  params: unknown
): Promise<IpcActionResult> {
  const { url, json, transport } = (params ?? {}) as {
    url?: unknown;
    json?: unknown;
    transport?: unknown;
  };
  let target: McpProbeTarget | McpStdioProbeTarget;
  if (typeof json === "string" && json.trim()) {
    if (!deps.resolveMcpProbeTarget) throw new Error("probeMcpServer(json) not available");
    target = deps.resolveMcpProbeTarget(json);
  } else if (typeof url === "string" && url.trim()) {
    target = {
      url: url.trim(),
      ...(transport === "sse" || transport === "streamable-http" ? { transport } : {})
    };
  } else {
    throw new Error("probeMcpServer needs a url or the server json");
  }
  return { handled: true, result: await probeMcpServer(target) };
}

export async function handleMcpAction(
  context: McpProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_MCP_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;
  const installed = await handleMcpInstallAction(deps, method, params);
  if (installed.handled) return installed;
  const configured = await handleMcpConfigAction(deps, method, params);
  if (configured.handled) return configured;

  switch (method) {
    case "listMcpServers":
      return listMcpServersAction(deps, params);

    case "listMcpConnectorCatalog":
      return connectorCatalogAction(deps, params);

    case "setTaskMcpServers": {
      const { servers } = params as { servers?: string[] };
      deps.agentController.setTaskEnabledMcpServers(
        Array.isArray(servers) ? servers.map((server) => String(server)) : []
      );
      return {
        handled: true,
        result: {
          success: true,
          toolDiagnostics: deps.agentController.getToolDiagnostics()
        }
      };
    }

    case "getMcpAppView":
      return mcpAppViewAction(deps, params);

    case "callMcpAppTool":
      return mcpAppToolAction(deps, params);

    case "getPendingMcpProjectServers":
    case "trustMcpProjectServer":
    case "blockMcpProjectServer":
      return handleMcpProjectTrustAction(deps, method, params);

    case "probeMcpServer":
      return probeServerAction(deps, params);
  }

  return { handled: false };
}
