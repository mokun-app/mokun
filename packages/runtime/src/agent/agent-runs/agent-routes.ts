// ── Agents over IPC ─────────────────────────────────────────────────────────
// The GUI server's side of `listAgents` … `getAgentsStatus`: definitions from
// the runtime's catalog and writer, runs from the ledger and launcher. The
// runtime processor only forwards (`AgentsHost`).
import { agentConfigKey } from "./preflight.js";
import { agentTrustSubjectOfInput, type AgentTrustState } from "./agent-trust.js";
import { chatAgentSeedOf } from "./chat-seed.js";
import {
  findAgentDefinitionFile,
  inlineAgentEntry,
  deleteAgentDefinition,
  saveAgentDefinition,
  type AgentDefinitionInput
} from "../sub-agent/agent-definition-writer.js";
import { readSession } from "../../sessions/session-store.js";
import { readAgentDefinition, type AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { permissionRuleIdentity } from "../../permissions/permission-rule-parse.js";
import { suggestAgentHandle } from "./agent-handle.js";
import type { AgentHomeParam, AgentsHost, AgentWriteScope } from "./agents-wire.js";

import {
  agentOwnPaused,
  agentPauseKey,
  agentTrustDigestOf,
  agentTrustOf,
  recordAgentConsent,
  type AgentProject,
  findAgentEntry,
  loadProjectAgents,
  runProjectOf,
  agentTitle,
  homeRefusal,
  servedAgentCatalog,
  summarizeAgent
} from "./agent-catalog.js";
import { moveAgentRoute } from "./agent-move.js";
import { applyAgentGrants, isUnattendedTrigger } from "./agent-run-grants.js";
import { agentRunHub } from "./agent-run-hub.js";
import { startAgentRun } from "./agent-run-launcher.js";
import { listInbox, runWire } from "./agent-run-inbox.js";
import { pendingByAgent } from "./agent-status-pending.js";
import { runPreflight } from "./agent-preflight.js";
import { advanceScheduleCursors } from "./agent-pause.js";
import { listScheduledWorkspaces } from "./agent-workspace-schedule.js";
import { draftAgentRoute, permissionCatalogRoute, type DraftHost } from "./agent-draft-host.js";
import type { AppSettings } from "../../settings/app-settings.js";
import type { LaunchHost } from "./agent-run-launcher.js";
import type { RunChatScope } from "./run-host-views.js";

/** What the agent routes read of their host: the launcher's and the draft's host, the project on screen and a settings change. */
export type AgentRoutesHost<S extends RunChatScope = RunChatScope> = LaunchHost<S> &
  DraftHost & {
    focusedProjectRoot: () => string;
    changeSettings: (change: (current: AppSettings) => AppSettings) => Promise<unknown>;
  };
import { resolveAgentProject } from "./agent-catalog.js";

function requireEntry(ctx: AgentRoutesHost, name: string, projectId?: AgentHomeParam) {
  const project = resolveAgentProject(ctx, projectId);
  const entry = findAgentEntry(loadProjectAgents(ctx, project), name);
  if (!entry) throw new Error(`No automation named "${name}"`);
  return { project, entry };
}

/** The entry of a definition the caller may write: it lives in `scope`. */
function requireWritableEntry(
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

/** The definition in `file`, read on its own: a twin of the same name in another scope is not mistaken for it. */
function entryOfFile(file: string, scope: AgentWriteScope): AgentCatalogEntry | undefined {
  return readAgentDefinition(file, scope);
}

/**
 * Saving through Mokun's writer is the user's own act — but they consent to
 * the definition they edited, not to whatever the file held besides. The
 * writer merges the input into the file (a field the input leaves out stays),
 * so consent is recorded only when the input and the file now on disk digest
 * the same; otherwise the agent stays untrusted/changed and the client shows
 * the trust card. A hand edit of the file never passes here.
 */
function trustSaved(
  ctx: AgentRoutesHost,
  project: AgentProject,
  scope: AgentWriteScope,
  input: AgentDefinitionInput,
  file: string
): AgentTrustState | undefined {
  const entry = entryOfFile(file, scope);
  if (!entry) return undefined;
  const saved = agentTrustDigestOf(ctx, project, entry);
  if (agentTrustDigestOf(ctx, project, agentTrustSubjectOfInput(scope, input)) === saved) {
    return recordAgentConsent(ctx, project, entry, saved)?.state;
  }
  return agentTrustOf(ctx, project, entry)?.state;
}

/** Consent to the definition now on disk, for a change that only added one rule to a reviewed file. */
function recordSavedAs(
  ctx: AgentRoutesHost,
  project: AgentProject,
  scope: AgentWriteScope,
  file: string
): void {
  const entry = entryOfFile(file, scope);
  if (entry) recordAgentConsent(ctx, project, entry);
}

/** Why a save must not overwrite what is on disk, or undefined when it may. */
function saveConflict(
  ctx: AgentRoutesHost,
  project: AgentProject,
  params: Parameters<AgentsHost["saveAgent"]>[0],
  existing: string | undefined
): ReturnType<AgentsHost["saveAgent"]> | undefined {
  const { scope, definition, expectedDigest, create } = params;
  if (create === true && existing) {
    return {
      success: false,
      errorCode: "agent_exists",
      error: `An automation named "${definition.name}" already exists`
    };
  }
  if (expectedDigest === undefined) return undefined;
  const current = existing ? entryOfFile(existing, scope) : undefined;
  if (current && agentTrustDigestOf(ctx, project, current) === expectedDigest) return undefined;
  return {
    success: false,
    errorCode: "agent_changed",
    error: `Automation "${definition.name}" changed since you opened it`
  };
}

function trustAgentRoute(
  ctx: AgentRoutesHost,
  params: Parameters<AgentsHost["trustAgentDefinition"]>[0]
): ReturnType<AgentsHost["trustAgentDefinition"]> {
  const { project, entry } = requireEntry(ctx, params.name, params.projectId);
  const recorded = recordAgentConsent(ctx, project, entry, params.digest);
  agentRunHub(ctx).invalidateCatalog();
  return { success: true, ...(recorded ? { trust: recorded.state } : {}) };
}

/**
 * "Started" in the chat the user started the run from: a display-only notice
 * (never model history) saved with that chat. A chat that has no message yet
 * is not saved, so the notice lives only while it is open.
 */
function noteAgentStarted<S extends RunChatScope>(
  ctx: AgentRoutesHost<S>,
  fromSessionId: string | undefined,
  runSessionId: string,
  title: string
): void {
  const from = fromSessionId ? ctx.sessionHost.get(fromSessionId) : undefined;
  if (!from || from.sessionId === runSessionId) return;
  from.store.applyNotice("agent_started", { title, sessionId: runSessionId });
  ctx.runSessions.save(from);
}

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

/**
 * The entry a run starts: the saved agent, or — for a dry run only — the
 * editor's unsaved draft, validated like a save and written nowhere.
 */
function runTarget(
  ctx: AgentRoutesHost,
  params: Parameters<AgentsHost["runAgent"]>[0]
): { project: AgentProject; entry: AgentCatalogEntry } {
  const { name, projectId, definition, scope, dryRun } = params;
  if (!definition) return requireEntry(ctx, name, projectId);
  if (dryRun !== true)
    throw new Error("An unsaved definition can only be previewed with a dry run");
  return {
    project: resolveAgentProject(ctx, projectId),
    entry: inlineAgentEntry(scope ?? "project", { ...definition, name })
  };
}

async function runAgentRoute(
  ctx: AgentRoutesHost,
  params: Parameters<AgentsHost["runAgent"]>[0]
): Promise<Awaited<ReturnType<AgentsHost["runAgent"]>>> {
  const { extraText, test, external, attachments, fromSessionId, dryRun } = params;
  const { project, entry } = runTarget(ctx, params);
  const attached = (attachments ?? []).filter((id): id is string => typeof id === "string");
  const unknown = attached.filter((id) => ctx.attachments.describe([id]).length === 0);
  if (unknown.length > 0) return { success: false, error: `Unknown attachment: ${unknown[0]}` };
  if (attached.length > 0 && entry.mode === "script") {
    return { success: false, error: "A script automation takes no attachments" };
  }
  // A script has no tool boundary to simulate at: it would run for real.
  if (dryRun && entry.mode === "script") {
    return { success: false, error: "A script automation cannot be previewed with a dry run" };
  }
  const kind =
    test || dryRun ? "test" : external ? "external" : extraText?.trim() ? "mention" : "manual";
  const started = await startAgentRun(ctx, {
    // A preview never joins the agent's persistent chat: that chat would stay simulated.
    entry: dryRun ? { ...entry, session: "new" } : entry,
    project,
    kind,
    ...(dryRun ? { dryRun: true } : {}),
    ...(extraText?.trim() ? { extraText } : {}),
    ...(attached.length > 0 ? { attachments: attached } : {})
  });
  if (started.status === "started") {
    noteAgentStarted(ctx, fromSessionId, started.sessionId, agentTitle(entry));
    return { success: true, sessionId: started.sessionId };
  }
  if (started.status === "refused") {
    return { success: false, error: started.code, errorCode: started.code };
  }
  // Facts, not sentences: the client words the codes it knows and never shows them raw.
  const problems =
    started.status === "blocked"
      ? started.problems.map(({ code, subject }) => ({ code, subject }))
      : [{ code: started.reason, subject: entry.name }];
  return {
    success: false,
    error: started.status === "blocked" ? `blocked: ${started.reason}` : "The automation is busy",
    blocked: { problems }
  };
}

function addAgentGrantRoute(
  ctx: AgentRoutesHost,
  params: Parameters<AgentsHost["addAgentGrant"]>[0]
): ReturnType<AgentsHost["addAgentGrant"]> {
  const { name, scope, projectId, rule } = params;
  const writePaths = {
    workspaceRoot: resolveAgentProject(ctx, projectId).root,
    configDir: ctx.configDir
  };
  const { project, entry } = requireWritableEntry(ctx, name, scope, projectId);
  const seen = new Set<string>();
  const grants = [...(entry.grants ?? []), rule.trim()].filter((grant) => {
    const identity = permissionRuleIdentity(grant);
    return !seen.has(identity) && !!seen.add(identity);
  });
  const before = agentTrustOf(ctx, project, entry);
  const trusted = !before || before.state === "trusted";
  const saved = saveAgentDefinition(writePaths, scope, {
    name: entry.name,
    description: entry.description,
    grants
  });
  // One more rule is not consent to the rest of a file the user never reviewed.
  if (trusted) recordSavedAs(ctx, project, scope, saved.path);
  const hub = agentRunHub(ctx);
  const home = runProjectOf(ctx, project, entry);
  for (const run of hub.ledger.runsOf(home.root, entry.name)) {
    const live = run.status === "running" || run.status === "waiting";
    if (live && isUnattendedTrigger(run.trigger) && ctx.sessionHost.get(run.sessionId)) {
      // An agent awaiting consent grants nothing of its file, not even to a live run: only the rule just added.
      applyAgentGrants(ctx, run.sessionId, trusted ? grants : [rule.trim()]);
    }
  }
  hub.invalidateCatalog();
  return { success: true, grants };
}

export function createAgentsHost(ctx: AgentRoutesHost): AgentsHost {
  const writePaths = (projectId?: AgentHomeParam) => ({
    workspaceRoot: resolveAgentProject(ctx, projectId).root,
    configDir: ctx.configDir
  });
  return {
    listAgents: (params) => listAgentsRoute(ctx, params),
    saveAgent: (params) => {
      const { scope, projectId, definition } = params;
      const refusal = scope === "project" ? homeRefusal(ctx, projectId) : null;
      if (refusal) {
        return {
          success: false,
          errorCode: refusal,
          error: `The project cannot hold automations: ${refusal}`
        };
      }
      const project = resolveAgentProject(ctx, projectId);
      const existing = findAgentDefinitionFile(writePaths(projectId), scope, definition.name);
      const conflict = saveConflict(ctx, project, params, existing);
      if (conflict) return conflict;
      const saved = saveAgentDefinition(writePaths(projectId), scope, definition);
      const trust = trustSaved(ctx, project, scope, definition, saved.path);
      agentRunHub(ctx).invalidateCatalog();
      return { success: true, path: saved.path, ...(trust ? { trust } : {}) };
    },
    moveAgent: (params) => moveAgentRoute(ctx, params),
    deleteAgent: ({ scope, projectId, name }) => {
      const deleted = deleteAgentDefinition(writePaths(projectId), scope, name);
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
    suggestAgentName: ({ title, projectId }) => {
      try {
        const taken = loadProjectAgents(ctx, resolveAgentProject(ctx, projectId)).agents.map(
          (agent) => agent.name
        );
        return { success: true, name: suggestAgentHandle(title, taken) };
      } catch (error) {
        return { success: false, error: unknownErrorMessage(error) };
      }
    },
    addAgentGrant: (params) => addAgentGrantRoute(ctx, params),
    trustAgentDefinition: (params) => trustAgentRoute(ctx, params),
    draftAgent: (params) => draftAgentRoute(ctx, params),
    listAgentPermissionCatalog: () => permissionCatalogRoute(ctx),
    checkAgent: async ({ name, projectId }) => {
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
    },
    listScheduledWorkspaces: ({ paths, slots }) => ({
      success: true,
      ...listScheduledWorkspaces(ctx, paths, new Date(), slots)
    }),
    listAgentInbox: (params) => ({ success: true, runs: listInbox(ctx, params) }),
    setAgentPaused: ({ name, scope, projectId, paused }) => {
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
    },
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
        noteSuppressedError("agent-ipc-host.agentMode", error, "probe");
        return undefined;
      }
    },
    getAgentsStatus: () => agentRunHub(ctx).status()
  };
}
