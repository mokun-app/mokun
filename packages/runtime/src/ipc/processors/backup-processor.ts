import { BackupCryptoError } from "../../backup/backup-crypto.js";
import { exportMokunBackup, importMokunBackup } from "../../backup/mokun-backup.js";
import { listPendingFolderGrants } from "../../backup/restored-grant-withhold.js";
import { confirmRestoredGrants, dropRestoredGrants } from "./restored-grant-actions.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_BACKUP_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";

export interface BackupProcessorContext {
  deps: IpcServerDeps;
}

/** The failure result; the password never appears in it, only the code a client acts on. */
function backupFailure(error: unknown): {
  success: false;
  error: string;
  errorCode?: BackupCryptoError["code"];
} {
  return {
    success: false,
    error: unknownErrorMessage(error),
    ...(error instanceof BackupCryptoError ? { errorCode: error.code } : {})
  };
}

export async function handleBackupAction(
  context: BackupProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_BACKUP_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;

  switch (method) {
    case "exportMokunBackup": {
      if (!deps.configDir) {
        return { handled: true, result: { success: false, error: "Data folder not available" } };
      }
      const { destinationPath, includeLogs, includeTraces, includeLsp, password } = params as {
        destinationPath?: string;
        includeLogs?: boolean;
        includeTraces?: boolean;
        includeLsp?: boolean;
        password?: string;
      };
      if (!destinationPath?.trim()) {
        return { handled: true, result: { success: false, error: "destinationPath is required" } };
      }
      try {
        const exported = await exportMokunBackup({
          configDir: deps.configDir,
          destinationPath: destinationPath.trim(),
          includeLogs: includeLogs === true,
          includeTraces: includeTraces === true,
          includeLsp: includeLsp === true,
          ...(password ? { password } : {})
        });
        return { handled: true, result: { success: true, ...exported } };
      } catch (error) {
        return { handled: true, result: backupFailure(error) };
      }
    }

    case "importMokunBackup": {
      if (!deps.configDir) {
        return { handled: true, result: { success: false, error: "Data folder not available" } };
      }
      const { archivePath, mode, password } = params as {
        archivePath?: string;
        mode?: "merge" | "replace";
        password?: string;
      };
      if (!archivePath?.trim()) {
        return { handled: true, result: { success: false, error: "archivePath is required" } };
      }
      try {
        const imported = await importMokunBackup({
          configDir: deps.configDir,
          archivePath: archivePath.trim(),
          mode: mode === "replace" ? "replace" : "merge",
          ...(password ? { password } : {})
        });
        return { handled: true, result: { success: true, ...imported } };
      } catch (error) {
        return { handled: true, result: backupFailure(error) };
      }
    }

    case "listRestoredFolderGrants":
    case "confirmRestoredFolderGrants":
    case "dropRestoredFolderGrants":
      return { handled: true, result: handleRestoredGrants(deps, method, params) };

    case "listSetupExportCandidates":
    case "exportSetupBundle":
    case "previewSetupBundle":
    case "importSetupBundle":
      return { handled: true, result: await handleSetupShare(deps, method, params) };
  }

  return { handled: false };
}

/** The folder grants a restore held back: list, confirm or drop (all without `ids`). */
function handleRestoredGrants(
  deps: Pick<
    IpcServerDeps,
    | "attachChatProjectReadOnlyPath"
    | "attachDesignFolderReadOnlyPath"
    | "configDir"
    | "getChatProject"
    | "sessionDeps"
    | "setChatProjectWorkingFolder"
    | "updateChatProject"
  >,
  method: string,
  params: unknown
): unknown {
  if (!deps.configDir) return { success: false, grants: [], error: "Data folder not available" };
  const ids = (params as { ids?: unknown } | null | undefined)?.ids;
  try {
    if (method === "confirmRestoredFolderGrants") {
      return confirmRestoredGrants(deps, deps.configDir, ids);
    }
    if (method === "dropRestoredFolderGrants") return dropRestoredGrants(deps.configDir, ids);
    return { success: true, grants: listPendingFolderGrants(deps.configDir) };
  } catch (error) {
    return { success: false, grants: [], error: unknownErrorMessage(error) };
  }
}

/** Setup bundles: failures come back as `{ success: false, error }` like the backup cases. */
async function handleSetupShare(
  deps: Pick<IpcServerDeps, "setupShare">,
  method: string,
  params: unknown
): Promise<unknown> {
  const port = deps.setupShare;
  if (!port) return { success: false, error: "Setup sharing is not available in this runtime" };
  const input = (params ?? {}) as Record<string, unknown>;
  try {
    switch (method) {
      case "listSetupExportCandidates": {
        // Names and shapes for the picker — never the folders or MCP env/header values.
        const candidates = await port.listCandidates();
        return {
          success: true,
          skills: candidates.skills.map(({ id, name, description }) => ({ id, name, description })),
          commands: candidates.commands.map(({ name }) => ({ name })),
          agents: candidates.agents.map(({ name }) => ({ name })),
          mcpServers: candidates.mcpServers.map(({ name, transport, url, command }) => ({
            name,
            transport,
            ...(url ? { url } : {}),
            ...(command ? { command } : {})
          })),
          ...(candidates.hooks ? { hooks: { commandCount: candidates.hooks.commandCount } } : {})
        };
      }
      case "exportSetupBundle": {
        const { destinationPath, name, selection, decisions } = input as {
          destinationPath?: string;
          name?: string;
          selection: Parameters<typeof port.exportBundle>[0]["selection"];
          decisions?: Record<string, "include" | "exclude">;
        };
        const result = await port.exportBundle({
          ...(destinationPath?.trim() ? { destinationPath: destinationPath.trim() } : {}),
          selection,
          ...(name ? { name } : {}),
          ...(decisions ? { decisions } : {})
        });
        return { success: true, ...result };
      }
      case "previewSetupBundle":
        return {
          success: true,
          preview: await port.previewBundle(String(input["archivePath"]).trim())
        };
      default: {
        const { archivePath, expectedDigest, skip, replace } = input as {
          archivePath: string;
          expectedDigest: string;
          skip?: string[];
          replace?: string[];
        };
        const result = await port.importBundle({
          archivePath: archivePath.trim(),
          expectedDigest,
          ...(Array.isArray(skip) ? { skip } : {}),
          ...(Array.isArray(replace) ? { replace } : {})
        });
        return { success: result.errors.length === 0, ...result };
      }
    }
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}
