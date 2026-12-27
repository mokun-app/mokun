// ── The phone's gateway (`gui run --companion`) ─────────────────────────────
// The listener a paired phone talks to. It hosts no conversation: every chat has one
// writer, the Mac runtime it lives in. The gateway keeps what belongs to the door —
// the pinned TLS certificate, pairing, device tokens, lockout and the audit log —,
// forwards the phone to the runtime that hosts its chat (`companion-proxy.ts`), answers
// `COMPANION_GATEWAY_METHODS` and queues the runtimes the Mac app should start. No
// provider, MCP, memory or index boots here; the chat store's list is read only while
// code chats are off for the phone, to keep them out of what is forwarded.
import { appendFileSync, existsSync, renameSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";
import {
  AgentStore,
  IpcServer,
  createCompanionAccess,
  type CompanionAccess,
  type IpcServerDeps
} from "@mokun/runtime";

import {
  acquireRuntimeLease,
  announceReady,
  beginBootLog,
  cleanupOnParentDeathOrSignal,
  resolveRuntimeIdentity
} from "./boot-log.js";
import { listCodeProjects, wakeCodeProject } from "./companion-code-projects.js";
import {
  createCompanionProxy,
  type CompanionProxy,
  type CompanionProxyHost
} from "./companion-proxy.js";
import { followCodeConversationIds } from "./companion-session-route.js";
import { hardShutdown, installCrashGuards, safeErrorMessage } from "./hard-shutdown.js";
import { deleteLockfile } from "@mokun/runtime";
import { runShutdown } from "./runtime-shutdown.js";

/** The port a phone pairs with unless the Mac app names another. @provenance contract */
const DEFAULT_GATEWAY_PORT = 8790;

/** The audit log is rotated once past this size. @provenance design */
const AUDIT_ROTATE_BYTES = 512 * 1024;

export interface CompanionGatewayOptions {
  /** The chat workspace: its hash names the chat runtime the phone's chats go to. */
  workspace?: string;
  port?: number;
}

/**
 * JSONL of the door's events (connects, auth failures, lockouts, approvals) at
 * `<configDir>/companion-audit.jsonl`; the Mac's Settings read the file directly.
 */
export function companionAuditLog(configDir: string): (event: unknown) => void {
  const file = path.join(configDir, "companion-audit.jsonl");
  return (event) => {
    try {
      if (existsSync(file) && statSync(file).size > AUDIT_ROTATE_BYTES) {
        renameSync(file, `${file}.1`);
      }
      appendFileSync(file, `${JSON.stringify(event)}\n`);
    } catch (error) {
      // The audit must never break serving.
      console.error(`[companion-gateway] audit not written: ${safeErrorMessage(error)}`);
    }
  };
}

/**
 * The IPC deps the gateway's listener runs on. Its conversation surface is never
 * reached: the proxy forwards or refuses every route but `/health` and the admin
 * routes, and answers only the gateway methods locally. The empty store is what
 * the listener's state broadcaster subscribes to; nothing writes it.
 */
export function gatewayIpcDeps(input: {
  workspaceRoot: string;
  workspaceHash: string;
  buildHash: string;
  configDir: string;
  access: CompanionAccess;
}): IpcServerDeps {
  const projects = { configDir: input.configDir, companionAccess: input.access };
  const deps: Pick<
    IpcServerDeps,
    | "store"
    | "workspaceRoot"
    | "workspaceHash"
    | "buildHash"
    | "companionSurface"
    | "getAvailableModels"
    | "getWorkspaceSummary"
    | "listCodeProjects"
    | "wakeCodeProject"
  > = {
    store: new AgentStore(),
    workspaceRoot: input.workspaceRoot,
    workspaceHash: input.workspaceHash,
    buildHash: input.buildHash,
    companionSurface: "chat",
    getAvailableModels: () => [],
    getWorkspaceSummary: () => "",
    listCodeProjects: () => Promise.resolve(listCodeProjects(projects)),
    wakeCodeProject: (projectId) => Promise.resolve(wakeCodeProject(projects, projectId))
  };
  return deps as IpcServerDeps;
}

/**
 * The door a paired phone passes: the switch-aware proxy, and the access store whose
 * "Allow code chats" change tells connected phones to list their chats again.
 */
export function companionDoor(
  access: CompanionAccess,
  host: Omit<CompanionProxyHost, "allowCodeChats">
): { access: CompanionAccess; proxy: CompanionProxy } {
  const proxy = createCompanionProxy({ ...host, allowCodeChats: () => access.allowCodeChats() });
  return {
    proxy,
    access: {
      ...access,
      setAllowCodeChats: (allow) => {
        const changed = allow !== access.allowCodeChats();
        access.setAllowCodeChats(allow);
        if (changed) proxy.announceListChange();
      }
    }
  };
}

export async function runCompanionGateway(opts: CompanionGatewayOptions = {}): Promise<void> {
  const bootStartedAt = beginBootLog("companion", false);
  installCrashGuards();
  const workspaceRoot = opts.workspace ?? process.cwd();
  // Loopback unless the Mac app passes the user's "other devices" opt-in.
  const bindHost = process.env.MOKUN_COMPANION_BIND ?? "127.0.0.1";
  console.error(`[companion-gateway] boot started workspace=${workspaceRoot} bind=${bindHost}`);
  if (bindHost === "0.0.0.0") {
    console.error(
      "[companion-gateway] binding 0.0.0.0 — restrict reachability to your tailnet/LAN via firewall; never expose this port to the public internet"
    );
  }
  const { workspaceHash, buildHash } = await resolveRuntimeIdentity(workspaceRoot, true);
  const configDir = getGlobalConfigDirFromEnv({ homeDir: os.homedir() });
  const audit = companionAuditLog(configDir);
  const { access, proxy } = companionDoor(createCompanionAccess(configDir), {
    codeChatIds: followCodeConversationIds(configDir),
    chatProjectId: workspaceHash,
    wakeChat: () =>
      access.runtimeWake.enqueue({
        projectId: workspaceHash,
        workspace: workspaceRoot,
        mode: "chat"
      }),
    audit
  });

  const ipcServer = new IpcServer(
    gatewayIpcDeps({ workspaceRoot, workspaceHash, buildHash, configDir, access }),
    opts.port ?? DEFAULT_GATEWAY_PORT,
    {
      bindHost,
      clientAuthTier: "companion",
      companionAccess: access,
      routeExtension: proxy,
      onAuditEvent: audit
    }
  );
  const port = await ipcServer
    .start()
    .catch((error: unknown) =>
      hardShutdown(`companion listener failed to listen: ${safeErrorMessage(error)}`, 1)
    );

  const stopHeartbeat = acquireRuntimeLease(workspaceHash, "companion", port, {
    authToken: ipcServer.getAuthToken(),
    buildHash
  });
  announceReady(port, ipcServer.getAuthToken(), buildHash);
  console.error(`[companion-gateway] ready port=${port} boot_ms=${Date.now() - bootStartedAt}`);

  let stopWatchdog: () => void = () => {};
  let cleaningUp = false;
  const cleanup = async (exitCode = 0): Promise<void> => {
    if (cleaningUp) return;
    cleaningUp = true;
    await runShutdown(exitCode, [
      [
        ["parent-watchdog", () => stopWatchdog()],
        ["lease-heartbeat", stopHeartbeat],
        ["lockfile", () => deleteLockfile(workspaceHash, "companion")],
        ["ipc", () => ipcServer.stop()]
      ]
    ]);
  };
  stopWatchdog = cleanupOnParentDeathOrSignal(cleanup);
}
