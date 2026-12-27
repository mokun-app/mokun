// ── Agents over IPC ─────────────────────────────────────────────────────────
// The GUI server's side of `listAgents` … `getAgentsStatus`: definitions from
// the runtime's catalog and writer, runs from the ledger and launcher. The
// runtime processor only forwards (`AgentsHost`).
import { agentConfigKey } from "./preflight.js";
import { chatAgentSeedOf } from "./chat-seed.js";
import { deleteAgentDefinition } from "../sub-agent/agent-definition-writer.js";
import { readSession } from "../../sessions/session-store.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { saveAgentRoute } from "./agent-definition-routes.js";
import { definitionPaths } from "./agent-route-host.js";
import { checkAgentHandle, suggestAgentHandle } from "./agent-handle.js";
import type { AgentsHost } from "./agents-ipc-wire.js";

import {
  type AgentProject,
  findAgentEntry,
  loadProjectAgents,
  runProjectOf,
  servedAgentCatalog
} from "./agent-catalog.js";
import { summarizeAgent } from "./agent-summary.js";
import { agentOwnPaused, agentPauseKey } from "./agent-trigger-state.js";
import { moveAgentRoute } from "./agent-move.js";
import { agentRunHub } from "./agent-run-hub.js";
import { listInbox, runWire } from "./agent-run-inbox.js";
import { pendingByAgent } from "./agent-status-pending.js";
import { runPreflight } from "./agent-preflight.js";
import { advanceScheduleCursors } from "./agent-pause.js";
import { listScheduledWorkspaces } from "./agent-workspace-schedule.js";
import { draftAgentRoute, permissionCatalogRoute } from "./agent-draft-host.js";
import { resolveAgentProject } from "./agent-catalog.js";
import { type AgentRoutesHost, requireEntry, requireWritableEntry } from "./agent-route-host.js";
import { trustAgentRoute, addAgentGrantRoute } from "./agent-definition-routes.js";
import { runAgentRoute } from "./agent-run-routes.js";

function summaryOf(
  ctx: AgentRoutesHost,
  project: AgentProject,
  entry: AgentCatalogEntry,
  locale: string | undefined,
  pending: ReturnType<typeof pendingByAgent>
) {
  const hub = agentRunHub(ctx);
  const { root } = runProjectOf(ctx, project, entry);
  return summarizeAgent(
    ctx,
    project,
    entry,
    hub.ledger,
    new Date(),
    hub.diagnosticsOf(root, entry.name, agentConfigKey(entry)),
    locale,
    pending.get(`${root}\n${entry.name}`)
  );
}

function listAgentsRoute(
  ctx: AgentRoutesHost,
  params: Parameters<AgentsHost["listAgents"]>[0]
): ReturnType<AgentsHost["listAgents"]> {
  const hub = agentRunHub(ctx);
  hub.invalidateCatalog();
  const pending = pendingByAgent(hub.ledger);
  if (params?.allProjects === true) {
    const { agents, diagnostics } = servedAgentCatalog(ctx);
    return {
      success: true,
      agents: agents.map(({ project, entry }) =>
        summaryOf(ctx, project, entry, params.locale, pending)
      ),
      diagnostics
    };
  }
  const project = resolveAgentProject(ctx, params?.projectId);
  const catalog = loadProjectAgents(ctx, project);
  return {
    success: true,
    projectId: project.projectId,
    agents: catalog.agents.map((entry) => summaryOf(ctx, project, entry, params?.locale, pending)),
    diagnostics: catalog.diagnostics
  };
}

function suggestAgentNameRoute(
  ctx: AgentRoutesHost,
  { title, projectId, handle }: Parameters<AgentsHost["suggestAgentName"]>[0]
): ReturnType<AgentsHost["suggestAgentName"]> {
  try {
    const taken = loadProjectAgents(ctx, resolveAgentProject(ctx, projectId)).agents.map(
      (agent) => agent.name
    );
    return handle === undefined
      ? { success: true, name: suggestAgentHandle(title, taken) }
      : { success: true, ...checkAgentHandle(handle, title, taken) };
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}

async function checkAgentRoute(
  ctx: AgentRoutesHost,
  { name, projectId }: Parameters<AgentsHost["checkAgent"]>[0]
): Promise<Awaited<ReturnType<AgentsHost["checkAgent"]>>> {
  const { project, entry } = requireEntry(ctx, name, projectId);
  const home = runProjectOf(ctx, project, entry);
  const problems = await runPreflight(ctx, entry, home);
  agentRunHub(ctx).noteCheck(
    runProjectOf(ctx, project, entry).root,
    entry.name,
    agentConfigKey(entry),
    problems
  );
  return { success: true, ok: problems.length === 0, problems, checkedAt: Date.now() };
}

function setAgentPausedRoute(
  ctx: AgentRoutesHost,
  { name, scope, projectId, paused }: Parameters<AgentsHost["setAgentPaused"]>[0]
): ReturnType<AgentsHost["setAgentPaused"]> {
  const { project, entry } = requireWritableEntry(ctx, name, scope, projectId);
  const hub = agentRunHub(ctx);
  const root = runProjectOf(ctx, project, entry).root;
  // Before the state changes: the catalog watch must not find a missed slot to run.
  if (!paused && agentOwnPaused(hub.ledger, root, entry)) {
    advanceScheduleCursors(ctx, { name: entry.name, root });
  }
  // User-side state for every source: a repository file cannot pause or resume itself.
  hub.ledger.setPaused(agentPauseKey(root, entry), paused);
  hub.invalidateCatalog();
  return { success: true };
}

export function createAgentsHost(ctx: AgentRoutesHost): AgentsHost {
  return {
    listAgents: (params) => listAgentsRoute(ctx, params),
    saveAgent: (params) => saveAgentRoute(ctx, params),
    moveAgent: (params) => moveAgentRoute(ctx, params),
    deleteAgent: ({ scope, projectId, name }) => {
      const deleted = deleteAgentDefinition(definitionPaths(ctx, projectId), scope, name);
      agentRunHub(ctx).invalidateCatalog();
      return { success: true, deleted };
    },
    runAgent: (params) => runAgentRoute(ctx, params),
    listAgentRuns: ({ name, projectId }) => {
      const project = resolveAgentProject(ctx, projectId);
      const entry = findAgentEntry(loadProjectAgents(ctx, project), name);
      const home = entry ? runProjectOf(ctx, project, entry) : project;
      return {
        success: true,
        runs: agentRunHub(ctx).ledger.runsOf(home.root, name).map(runWire)
      };
    },
    suggestAgentName: (params) => suggestAgentNameRoute(ctx, params),
    addAgentGrant: (params) => addAgentGrantRoute(ctx, params),
    trustAgentDefinition: (params) => trustAgentRoute(ctx, params),
    draftAgent: (params) => draftAgentRoute(ctx, params),
    listAgentPermissionCatalog: () => permissionCatalogRoute(ctx),
    checkAgent: (params) => checkAgentRoute(ctx, params),
    listScheduledWorkspaces: ({ paths, slots }) => ({
      success: true,
      ...listScheduledWorkspaces(ctx, paths, new Date(), slots)
    }),
    listAgentInbox: (params) => ({ success: true, runs: listInbox(ctx, params) }),
    setAgentPaused: (params) => setAgentPausedRoute(ctx, params),
    setAgentsPaused: async ({ paused }) => {
      // `applyAgentsPauseChange` runs inside the settings update.
      await ctx.changeSettings((current) => ({
        ...current,
        agentsPaused: paused
      }));
      return { success: true, paused: ctx.settings.agentsPaused === true };
    },
    getChatAgentSeed: ({ sessionId }) => {
      const live = ctx.sessionHost.get(sessionId)?.store.getState().messages;
      const messages = live ?? readSession(sessionId)?.messages;
      if (!messages) return { success: false, error: "Unknown chat" };
      const seed = chatAgentSeedOf(messages);
      return { success: true, ...seed };
    },
    agentMode: ({ name, projectId }) => {
      try {
        return requireEntry(ctx, name, projectId).entry.mode ?? "agent";
      } catch (error) {
        noteSuppressedError("agent-routes.agentMode", error, "probe");
        return undefined;
      }
    },
    getAgentsStatus: () => agentRunHub(ctx).status()
  };
}
