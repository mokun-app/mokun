/**
 * The answers of a "Waiting for you" card ("Only this time", "Always allow",
 * "End run"; a dry run's question: "Run for real" = once, "Skip"). "Always" writes the rule into the agent's own file before
 * it answers the ask, so an imported (read-only) agent cannot take it.
 */

import type { AgentsApi } from "../application/agents-api.js";
import type { AgentWriteScope } from "../domain/agent-editor.js";
import type { AgentListing, AgentView, AgentWaitingView } from "../domain/agents.js";
import { uiText } from "../i18n/ui-text.js";

export type WaitingAnswer = "once" | "always" | "end" | "skip";

/** Runs with an answer on its way: a second click (or a second surface) waits for the first. */
const answering = new Set<string>();

/** The answers of a waiting card. "Always" writes the grant before it answers the ask. */
export async function answerWaiting(
  api: AgentsApi,
  listing: AgentListing | null,
  waiting: AgentWaitingView,
  answer: WaitingAnswer
): Promise<string | null> {
  if (answering.has(waiting.sessionId)) return null;
  answering.add(waiting.sessionId);
  try {
    return await answerWaitingOnce(api, listing, waiting, answer);
  } finally {
    answering.delete(waiting.sessionId);
  }
}

/** The agent a waiting run belongs to, looked up in the project the run lives in (not necessarily the served one). */
async function agentOfWaiting(
  api: AgentsApi,
  listing: AgentListing | null,
  waiting: AgentWaitingView
): Promise<AgentView | undefined> {
  const named = (agents: readonly AgentView[]): AgentView | undefined =>
    agents.find(
      (entry) =>
        entry.name === waiting.agent &&
        (!waiting.projectId || !entry.projectId || entry.projectId === waiting.projectId)
    );
  // A listing of every project already holds the agent of any project.
  const here =
    listing &&
    (listing.all === true || !waiting.projectId || listing.projectId === waiting.projectId);
  if (here) return named(listing.agents);
  const listed = await api.list(waiting.projectId || null);
  return listed.ok ? named(listed.value.agents) : undefined;
}

async function answerWaitingOnce(
  api: AgentsApi,
  listing: AgentListing | null,
  waiting: AgentWaitingView,
  answer: WaitingAnswer
): Promise<string | null> {
  if (answer === "end") {
    // Deny the parked ask first, so the run does not wait on it while it stops.
    await api.answerPermission(waiting.sessionId, false, waiting.askId);
    const ended = await api.cancelRun(waiting.sessionId);
    return ended.ok ? null : ended.error;
  }
  if (answer === "skip") {
    // Not allowed: the run goes on with the call simulated.
    const skipped = await api.answerPermission(waiting.sessionId, false, waiting.askId);
    return skipped.ok ? null : skipped.error;
  }
  // An allow is bound to the ask the user saw; without it the runtime would approve whichever is pending.
  if (!waiting.askId) return uiText("agents.waiting.noAskId");
  if (answer === "always" && waiting.rememberRule) {
    const agent = await agentOfWaiting(api, listing, waiting);
    // The rule is written into the agent's own file: an import is read-only, so there is nowhere to put it.
    if (agent && agent.source !== "user" && agent.source !== "project") {
      return uiText("agents.waiting.importedAlways", { source: agent.source });
    }
    // Where the rule is stored is unknown for an agent that is not listed: remember nothing.
    if (!agent) return uiText("agents.waiting.noGrantScope");
    const scope: AgentWriteScope = agent.source === "user" ? "user" : "project";
    const granted = await api.addGrant({
      name: waiting.agent,
      scope,
      projectId: waiting.projectId || agent.projectId || listing?.projectId || null,
      rule: waiting.rememberRule
    });
    if (!granted.ok) return granted.error;
  }
  const answered = await api.answerPermission(waiting.sessionId, true, waiting.askId);
  return answered.ok ? null : answered.error;
}
