// ── Agent preflight (GUI server) ────────────────────────────────────────────
// Gathers the facts an unattended start depends on — the model's endpoint, the
// MCP servers the agent names, the folders its triggers watch — and hands them
// to the runtime's judgement (`evaluatePreflight`). Used by the launcher before
// every schedule or folder start and by the doctor (`checkAgent`).
import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";
import {
  agentConfigKey,
  blockedReason,
  evaluatePreflight,
  mcpServersOf,
  type PreflightProblem
} from "./preflight.js";
import { blockIsRetried } from "./due-policy.js";
import { expandHome } from "../../workspace/workspace-path-resolve.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import type { AgentRunStartKind } from "./run-policy.js";
import { scriptCoveredByGrants } from "./script-grant.js";

import { type AgentProject } from "./agent-catalog.js";
import { agentTrustOf } from "./agent-consent.js";
import { folderPathProblem } from "./folder-scope.js";
import { agentRunHub, type RunHubHost } from "./agent-run-hub.js";
import type { ModelEndpoints, ProjectToolServers } from "./run-host-views.js";
import { entryNotifyMode } from "./agent-trigger-state.js";

/** What the preflight asks of its host beyond the run hub: the model server and the project's tool servers. */
export interface PreflightHost extends RunHubHost {
  modelEndpoints: ModelEndpoints;
  mcpStacks: ProjectToolServers;
}

type FolderState = "ok" | "missing" | "unreadable";

function folderState(folder: string): FolderState {
  try {
    if (!statSync(folder).isDirectory()) return "missing";
    accessSync(folder, constants.R_OK);
    return "ok";
  } catch (error) {
    noteSuppressedError("agent-preflight.folder", error, "probe");
    return (error as { code?: string }).code === "ENOENT" ? "missing" : "unreadable";
  }
}

async function modelFacts(ctx: PreflightHost, entry: AgentCatalogEntry) {
  const provider = entry.model?.provider ?? ctx.settings.provider ?? "";
  const connection = ctx.modelEndpoints.connectionInfo(
    { ...ctx.settings, provider },
    { redact: false }
  );
  const reached = await ctx.modelEndpoints.reachable({ baseUrl: connection.baseUrl });
  return {
    subject: entry.model?.id ?? provider,
    ...(reached.ok ? {} : { problem: reached.code })
  };
}

async function connectedMcpServers(
  ctx: PreflightHost,
  named: readonly string[],
  home: AgentProject
) {
  if (named.length === 0) return [];
  const root = ctx.mcpStacks.rootFor({ workspaceOverride: home.root });
  // MCP servers start on demand; the run would start them the same way.
  try {
    await ctx.mcpStacks.ensure(root);
  } catch (error) {
    noteSuppressedError("agent-preflight.mcp", error, "best-effort");
  }
  return ctx.mcpStacks.peek(root)?.connected ?? [];
}

export async function runPreflight(
  ctx: PreflightHost,
  entry: AgentCatalogEntry,
  home: AgentProject
): Promise<PreflightProblem[]> {
  const script = entry.mode === "script" && entry.script;
  // A script agent makes no model call and uses no MCP tools.
  const mcpServers = script ? [] : mcpServersOf(entry);
  const trust = agentTrustOf(ctx, home, entry);
  return evaluatePreflight({
    ...(trust && trust.state !== "trusted" ? { needsTrust: entry.name } : {}),
    ...(script
      ? {
          script: {
            command: script,
            granted: scriptCoveredByGrants(script, entry.grants ?? [], home.root)
          }
        }
      : { model: await modelFacts(ctx, entry) }),
    mcpServers,
    mcpConnected: await connectedMcpServers(ctx, mcpServers, home),
    folders: (entry.triggers ?? []).flatMap((trigger) => {
      if (trigger.kind !== "folder" || folderPathProblem(trigger.path)) return [];
      const folder = path.resolve(expandHome(trigger.path));
      return [{ path: folder, state: folderState(folder) }];
    })
  });
}

/**
 * The gate of an unattended start (and of any start of a script): runs the
 * preflight, remembers the result for the agent row and, when something is
 * wrong, records one `blocked` run in the ledger (unchanged problems are not
 * recorded again). A problem that passes by itself on a start the due logic
 * retries leaves no record: the due occurrence stands for it. Null = go ahead.
 */
export async function blockIfPreflightFails(
  ctx: PreflightHost,
  input: {
    entry: AgentCatalogEntry;
    home: AgentProject;
    kind: AgentRunStartKind;
    scheduledFor?: string;
  }
): Promise<{ status: "blocked"; reason: string; problems: PreflightProblem[] } | null> {
  const { entry, home } = input;
  const hub = agentRunHub(ctx);
  const configKey = agentConfigKey(entry);
  const problems = await runPreflight(ctx, entry, home);
  hub.noteCheck(home.root, entry.name, configKey, problems);
  if (problems.length === 0) return null;
  const reason = blockedReason(problems);
  if (!blockIsRetried(input.kind, problems)) {
    hub.ledger.recordBlocked({
      projectRoot: home.root,
      agent: entry.name,
      trigger: input.kind,
      problems,
      reason,
      blockedKey: configKey,
      notifyMode: entryNotifyMode(entry),
      ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {})
    });
  }
  return { status: "blocked", reason, problems };
}

/**
 * The gate of a start from outside the app (`mokun agent run`, MCP) that runs
 * no script: the definition must be trusted, whatever a client checked. Only
 * trust is asked; a model or folder problem does not refuse a start the user
 * watches. Null = go ahead.
 */
export function blockIfUntrusted(
  ctx: PreflightHost,
  input: { entry: AgentCatalogEntry; home: AgentProject; kind: AgentRunStartKind }
): { status: "blocked"; reason: string; problems: PreflightProblem[] } | null {
  const { entry, home } = input;
  const trust = agentTrustOf(ctx, home, entry);
  if (!trust || trust.state === "trusted") return null;
  const problems = evaluatePreflight({
    needsTrust: entry.name,
    mcpServers: [],
    mcpConnected: [],
    folders: []
  });
  const reason = blockedReason(problems);
  agentRunHub(ctx).ledger.recordBlocked({
    projectRoot: home.root,
    agent: entry.name,
    trigger: input.kind,
    problems,
    reason,
    blockedKey: agentConfigKey(entry),
    notifyMode: entryNotifyMode(entry)
  });
  return { status: "blocked", reason, problems };
}
