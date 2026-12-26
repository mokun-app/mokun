// ── Agent run route ─────────────────────────────────────────────────────────
// `runAgent`: a run the user starts, or the dry run of an unsaved draft.
import type { RunChatScope } from "./run-host-views.js";
import { type AgentRoutesHost, requireEntry } from "./agent-route-host.js";
import type { AgentsHost } from "./agents-ipc-wire.js";
import { type AgentProject, resolveAgentProject, agentTitle } from "./agent-catalog.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import { inlineAgentEntry } from "../sub-agent/agent-definition-writer.js";
import { startAgentRun } from "./agent-run-launcher.js";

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

export async function runAgentRoute(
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
