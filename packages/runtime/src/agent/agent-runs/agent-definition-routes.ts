// ── Agent definition routes ─────────────────────────────────────────────────
// Routes that write a definition or the consent to it.
import { findAgentDefinitionFile } from "../sub-agent/agent-definition-writer.js";
import { homeRefusal } from "./agent-catalog.js";
import { agentRunHub } from "./agent-run-hub.js";
import { definitionPaths } from "./agent-route-host.js";
import type { AgentWriteScope } from "./agents-wire.js";
import { type AgentCatalogEntry, readAgentDefinition } from "../sub-agent/agent-definitions.js";
import { type AgentRoutesHost, requireEntry, requireWritableEntry } from "./agent-route-host.js";
import { type AgentProject, resolveAgentProject, runProjectOf } from "./agent-catalog.js";
import {
  type AgentDefinitionInput,
  saveAgentDefinition
} from "../sub-agent/agent-definition-writer.js";
import { type AgentTrustState, agentTrustSubjectOfInput } from "./agent-trust.js";
import { agentTrustDigestOf, recordAgentConsent, agentTrustOf } from "./agent-consent.js";
import type { AgentsHost } from "./agents-ipc-wire.js";
import { permissionRuleIdentity } from "../../permissions/permission-rule-parse.js";
import { isUnattendedTrigger, applyAgentGrants } from "./agent-run-grants.js";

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
export function trustSaved(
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
export function saveConflict(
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

export function trustAgentRoute(
  ctx: AgentRoutesHost,
  params: Parameters<AgentsHost["trustAgentDefinition"]>[0]
): ReturnType<AgentsHost["trustAgentDefinition"]> {
  const { project, entry } = requireEntry(ctx, params.name, params.projectId);
  const recorded = recordAgentConsent(ctx, project, entry, params.digest);
  agentRunHub(ctx).invalidateCatalog();
  return { success: true, ...(recorded ? { trust: recorded.state } : {}) };
}

export function addAgentGrantRoute(
  ctx: AgentRoutesHost,
  params: Parameters<AgentsHost["addAgentGrant"]>[0]
): ReturnType<AgentsHost["addAgentGrant"]> {
  const { name, scope, projectId, rule } = params;
  const writePaths = definitionPaths(ctx, projectId);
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

export function saveAgentRoute(
  ctx: AgentRoutesHost,
  params: Parameters<AgentsHost["saveAgent"]>[0]
): ReturnType<AgentsHost["saveAgent"]> {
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
  const existing = findAgentDefinitionFile(definitionPaths(ctx, projectId), scope, definition.name);
  const conflict = saveConflict(ctx, project, params, existing);
  if (conflict) return conflict;
  const saved = saveAgentDefinition(definitionPaths(ctx, projectId), scope, definition);
  const trust = trustSaved(ctx, project, scope, definition, saved.path);
  agentRunHub(ctx).invalidateCatalog();
  return { success: true, path: saved.path, ...(trust ? { trust } : {}) };
}
