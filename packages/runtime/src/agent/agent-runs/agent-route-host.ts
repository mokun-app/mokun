// ── Agent route host ────────────────────────────────────────────────────────
// What the agent routes read of the GUI server, and the definition lookups they share.
import type { RunChatScope } from "./run-host-views.js";
import type { LaunchHost } from "./agent-run-start.js";
import type { DraftHost } from "./agent-draft-host.js";
import type { AppSettings } from "../../settings/app-settings.js";
import type { AgentHomeParam, AgentWriteScope } from "./agents-wire.js";
import { resolveAgentProject, findAgentEntry, loadProjectAgents } from "./agent-catalog.js";

/** What the agent routes read of their host: the launcher's and the draft's host, the project on screen and a settings change. */
export type AgentRoutesHost<S extends RunChatScope = RunChatScope> = LaunchHost<S> &
  DraftHost & {
    focusedProjectRoot: () => string;
    changeSettings: (change: (current: AppSettings) => AppSettings) => Promise<unknown>;
  };

export function requireEntry(ctx: AgentRoutesHost, name: string, projectId?: AgentHomeParam) {
  const project = resolveAgentProject(ctx, projectId);
  const entry = findAgentEntry(loadProjectAgents(ctx, project), name);
  if (!entry) throw new Error(`No automation named "${name}"`);
  return { project, entry };
}

/** The entry of a definition the caller may write: it lives in `scope`. */
export function requireWritableEntry(
  ctx: AgentRoutesHost,
  name: string,
  scope: AgentWriteScope,
  projectId?: AgentHomeParam
) {
  const found = requireEntry(ctx, name, projectId);
  if (found.entry.source !== scope) {
    throw new Error(`Agent "${name}" lives in "${found.entry.source}", not "${scope}"`);
  }
  return found;
}

/** Where the definition writer finds the project's and the user's agent files. */
export function definitionPaths(ctx: AgentRoutesHost, projectId?: AgentHomeParam) {
  return {
    workspaceRoot: resolveAgentProject(ctx, projectId).root,
    configDir: ctx.configDir
  };
}
