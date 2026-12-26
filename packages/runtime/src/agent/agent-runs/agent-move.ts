// ── Move an automation to another home ──────────────────────────────────────
// A definition lives either in its project's `.mokun/agents` (home = that
// project, handle works there only) or in the app-wide folder (home = none,
// `callable` everywhere). Moving carries the file byte for byte, the user's
// pause and consent; run history stays with the old home.
import { moveAgentDefinition } from "../sub-agent/agent-definition-writer.js";
import { readAgentDefinition } from "../sub-agent/agent-definitions.js";
import type { AgentWriteScope } from "./agents-wire.js";
import type { AgentsHost } from "./agents-ipc-wire.js";

import { SHARED_CHAT_PROJECT_ID } from "../../workspace/chat-session-layout.js";
import type { RunHubHost } from "./agent-run-hub.js";

/** The run hub's host, plus the project the clients show. */
type RouteHost = RunHubHost & { focusedProjectRoot: () => string };
import { advanceScheduleCursors } from "./agent-pause.js";
import {
  findAgentEntry,
  homeRefusal,
  loadProjectAgents,
  runProjectOf,
  type AgentProject
} from "./agent-catalog.js";
import { agentOwnPaused, agentPauseKey } from "./agent-trigger-state.js";
import { agentTrustOf, recordAgentConsent } from "./agent-consent.js";
import { agentRunHub } from "./agent-run-hub.js";
import { resolveAgentProject } from "./agent-catalog.js";

type MoveParams = Parameters<AgentsHost["moveAgent"]>[0];
type MoveResult = Awaited<ReturnType<AgentsHost["moveAgent"]>>;
type MoveEnd = MoveParams["from"];

const refuse = (errorCode: NonNullable<MoveResult["errorCode"]>, error: string): MoveResult => ({
  success: false,
  errorCode,
  error
});

/** Where the end's definition folder is: the app-wide folder ignores the project. */
function endOf(ctx: RouteHost, end: MoveEnd): { scope: AgentWriteScope; project: AgentProject } {
  return { scope: end.scope, project: resolveAgentProject(ctx, end.projectId) };
}

function hasLiveRun(ctx: RouteHost, root: string, name: string): boolean {
  return agentRunHub(ctx)
    .ledger.runsOf(root, name)
    .some((run) => run.status === "running" || run.status === "waiting");
}

export function moveAgentRoute(ctx: RouteHost, params: MoveParams): MoveResult {
  const { name, from, to } = params;
  if (to.scope === "user" && to.projectId && to.projectId !== SHARED_CHAT_PROJECT_ID) {
    return refuse("callable_needs_no_project", "An app-wide automation has no home project");
  }
  const refusal = to.scope === "project" ? homeRefusal(ctx, to.projectId) : null;
  if (refusal) return refuse(refusal, `The project cannot hold automations: ${refusal}`);
  const source = endOf(ctx, from);
  const target = endOf(ctx, to);
  const entry = findAgentEntry(loadProjectAgents(ctx, source.project), name);
  if (!entry || entry.source !== from.scope) {
    return refuse("agent_not_found", `No ${from.scope} automation named "${name}"`);
  }
  const sourceHome = runProjectOf(ctx, source.project, entry);
  const targetHome = runProjectOf(ctx, target.project, { source: to.scope });
  if (from.scope === to.scope && sourceHome.root === targetHome.root) {
    return refuse("same_home", "The automation already lives there");
  }
  if (hasLiveRun(ctx, sourceHome.root, entry.name)) {
    return refuse("agent_running", "Stop or finish its run before moving it");
  }
  const trust = agentTrustOf(ctx, source.project, entry);
  // Becoming app-wide would launder a definition nobody reviewed.
  if (to.scope === "user" && trust && trust.state !== "trusted") {
    return refuse("needs_trust", "Review the automation before making it callable everywhere");
  }
  const moved = moveAgentDefinition(
    { paths: { workspaceRoot: source.project.root, configDir: ctx.configDir }, source: from.scope },
    { paths: { workspaceRoot: target.project.root, configDir: ctx.configDir }, source: to.scope },
    entry.name
  );
  if (moved.status !== "moved") {
    return refuse(
      moved.status === "exists" ? "agent_exists" : "agent_not_found",
      moved.status === "exists" ? "The target already holds that name" : "The definition is gone"
    );
  }
  const hub = agentRunHub(ctx);
  const wasPaused = agentOwnPaused(hub.ledger, sourceHome.root, entry);
  const now = readAgentDefinition(moved.path, to.scope);
  // The user moved it: consent goes with it, but never to a definition they had not trusted.
  const consent =
    now && to.scope === "project" && (!trust || trust.state === "trusted")
      ? recordAgentConsent(ctx, target.project, now)
      : undefined;
  if (now) hub.ledger.setPaused(agentPauseKey(targetHome.root, now), wasPaused);
  hub.invalidateCatalog();
  // A new home has no schedule cursors: starting at now keeps the slots that passed from running.
  advanceScheduleCursors(ctx, { name: entry.name, root: targetHome.root });
  return { success: true, path: moved.path, ...(consent ? { trust: consent.state } : {}) };
}
