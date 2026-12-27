/**
 * The runtime calls of a project's pages. A page that shows one project's settings, skills, MCP
 * servers, memories or index speaks for that project by naming its id; native resolves the id to the
 * project's root (`src-tauri/src/project_addressing.rs`), the renderer never sends a path.
 */

import type { ChatStore } from "./chat-store.js";

/**
 * The methods native resolves a project id for (`PROJECT_ADDRESSED_METHODS` in
 * `src-tauri/src/project_addressing.rs`; `project-port.test.ts` pins the two lists together). Any other
 * method of a project's pane (the shared index, its pause and clear) is not about one project.
 */
export const PROJECT_ADDRESSED_METHODS: ReadonlySet<string> = new Set([
  "getSettings",
  "updateSettings",
  "patchSettings",
  "listSkills",
  "installSkill",
  "installFromRegistry",
  "getSkill",
  "listSkillFiles",
  "readSkillFile",
  "exportSkill",
  "deleteSkill",
  "setSkillEnabled",
  "listMcpServers",
  "listMcpConnectorCatalog",
  "addMcpServer",
  "installMcpBundle",
  "toggleMcpServer",
  "reconnectMcpServer",
  "updateMcpServer",
  "removeMcpServer",
  "setMcpDisabledTools",
  "getPendingMcpProjectServers",
  "trustMcpProjectServer",
  "blockMcpProjectServer",
  "listMemories",
  "getMemoryStats",
  "clearMemories",
  "deleteMemory",
  "updateMemory",
  "getProjectKnowledgeStatus",
  "refreshWorkspaceSummary"
]);

/** What the action adapters of a pane use of the store. */
export type RuntimePort = Pick<ChatStore, "executeRaw" | "execute" | "command" | "getSnapshot">;

/**
 * The methods whose runtime handler takes `scope: "global" | "project"` (`IpcSwitchScope`): the skill,
 * connector and settings routes that carry the app-wide switches. Native does not touch `scope`; only
 * `workspaceRoot` is the renderer's to leave out.
 */
const SCOPE_ADDRESSED_METHODS: ReadonlySet<string> = new Set([
  "getSettings",
  "updateSettings",
  "patchSettings",
  "listSkills",
  "listMcpServers",
  "listMcpConnectorCatalog",
  "addMcpServer"
]);

/**
 * What the project scope changes: the switch writes create a project's own override, and the settings
 * read answers the project's effective values (a code runtime's unscoped read is the app's).
 */
const OVERRIDE_WRITES: ReadonlySet<string> = new Set([
  "getSettings",
  "updateSettings",
  "patchSettings",
  "addMcpServer"
]);

type Params = Record<string, unknown> | undefined;

function withScope(method: string, params: unknown, scope: "global" | "project"): unknown {
  const record = params as Params;
  if (scope === "project" && !OVERRIDE_WRITES.has(method)) return params;
  if (!SCOPE_ADDRESSED_METHODS.has(method) || record?.scope !== undefined) return params;
  return { ...(record ?? {}), scope };
}

/**
 * `store` with every call naming chat project `projectId`; `scope: "project"` makes the switch writes
 * a project's own override, `scope: "global"` addresses the app and names no project at all.
 */
export function projectScopedPort(
  store: RuntimePort,
  projectId: string | null,
  scope?: "global" | "project"
): RuntimePort {
  const named = <T extends { projectId?: string }>(method: string, options?: T): T | undefined =>
    projectId !== null && PROJECT_ADDRESSED_METHODS.has(method)
      ? ({ ...(options ?? {}), projectId } as T)
      : options;
  const scoped = (method: string, params: unknown): unknown =>
    scope ? withScope(method, params, scope) : params;
  return {
    getSnapshot: () => store.getSnapshot(),
    executeRaw: (method, params, options) =>
      store.executeRaw(method, scoped(method, params), named(method, options)),
    execute: (method, params, options) =>
      store
        .executeRaw(method, scoped(method, params), named(method, options))
        .then((outcome) => outcome.kind === "ok"),
    command: (method, params, options) =>
      store.command(method, scoped(method, params), named(method, options))
  };
}

/** The app's own view: Skills and Connectors speak for every chat and every project alike. */
export function appScopedPort(store: RuntimePort): RuntimePort {
  return projectScopedPort(store, null, "global");
}
