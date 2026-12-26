// ── Dry run sessions (GUI server) ───────────────────────────────────────────
// A dry run is a run chat the user watches whose write- and delete-class tools
// are simulated and whose MCP calls ask the user (`agent/agent-runs/dry-run.ts`,
// `dry-run-mcp.ts`). The flag is bound to the run
// chat's session id: the chat's controller reads it per tool call
// (`AgentControllerDeps.getDryRun`), every other chat reads nothing.
import path from "node:path";

import { chatProjectLibraryRoot } from "../../workspace/chat-session-layout.js";
import { classifyAllowedRead, withAllowedRead } from "./grant-suggestions.js";
import { expandHome } from "../../workspace/workspace-path-resolve.js";
import { familyOfTools } from "./grant-summary.js";
import { literalRulePath, type DryRunSession } from "./dry-run.js";
import { mcpToolHint } from "../../tools/mcp-tool-policy.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import type { DryRunMcpAnswer, DryRunMcpQuestion } from "./dry-run-mcp.js";
import type { PermissionController } from "../permission/permission-middleware.js";

import {
  parkPermissionAskDialog,
  resolveGuiPermissionAsk
} from "../permission/permission-ask-transport.js";
import type { AgentProject } from "./agent-catalog.js";
import { setDryRun } from "./agent-dry-run-state.js";
import { agentRunHub, type RunHubHost } from "./agent-run-hub.js";
import type { AgentStore } from "../store/agent-store.js";
import type { ConnectedTools } from "./run-host-views.js";

/** The run hub's host with the project's connected tools at hand. */
type DryRunHost = RunHubHost & { mcpStacks: ConnectedTools };

/**
 * A folder-triggered agent reads files that only exist for one run and writes
 * under the library: a rule naming one transient file would never fit the next
 * run. Such a read is suggested as the trigger folder, such a write as the
 * library (`Edit(<library>/**)`); every other rule stays as the dry run named it.
 */
export function folderAgentRule(
  rule: string,
  triggers: ReadonlyArray<{ kind: string; path?: string }> | undefined,
  home: AgentProject
): string {
  const folders = (triggers ?? []).flatMap((t) =>
    t.kind === "folder" && t.path ? [path.resolve(expandHome(t.path))] : []
  );
  const parsed = parsePermissionRule(rule, "allow", "session");
  const glob = parsed?.pattern?.kind === "path" ? parsed.pattern.glob : undefined;
  // `//…` is the grammar's absolute path; a `[x]` class names the character itself.
  if (!parsed || !glob?.startsWith("//") || folders.length === 0) return rule;
  const target = glob.slice(1).replace(/\[(.)\]/g, "$1");
  const under = (dir: string) => {
    const rel = path.relative(dir, target);
    return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
  };
  const family = familyOfTools(parsed.tools, undefined);
  if (family === "files_read") {
    const folder = folders.find(under);
    return folder ? `Read(${literalRulePath(folder)}/**)` : rule;
  }
  if (family !== "files_write") return rule;
  const library = chatProjectLibraryRoot(home.root);
  return under(library) ? `Edit(${literalRulePath(library)}/**)` : rule;
}

/**
 * The question of a dry run about one MCP tool, parked on the run chat's own ask plane: allow
 * runs the call for real, deny skips it. Forced and without remember offers, so nothing
 * answers it for the person and "always allow" is never on it.
 */
async function askMcpCall(
  scope: { store: AgentStore },
  question: DryRunMcpQuestion
): Promise<DryRunMcpAnswer> {
  const resolution = await parkPermissionAskDialog(scope, {
    toolCallId: question.callId,
    prompt: {
      toolName: question.toolName,
      displayReason: question.label
    },
    forced: true,
    dryRun: {
      argsSummary: question.argsSummary,
      ...(question.hint ? { hint: question.hint } : {})
    }
  });
  if (resolution.allowed) return "run";
  return resolution.code === "cancelled" ? "cancelled" : "skip";
}

/** Mark a run chat as a dry run of `entry`; what its calls would do is recorded on its ledger run. */
export function startDryRun(
  ctx: DryRunHost,
  scope: { sessionId: string; store: AgentStore },
  entry: Pick<AgentCatalogEntry, "grants" | "triggers">,
  home: AgentProject
): void {
  const { sessionId } = scope;
  const ledger = agentRunHub(ctx).ledger;
  const toolOf = (name: string) =>
    ctx.mcpStacks
      .peek(ctx.mcpStacks.rootFor({ workspaceOverride: home.root }))
      ?.tools.find((tool) => tool.name === name);
  const session: DryRunSession = {
    workspaceRoot: home.root,
    grants: entry.grants ?? [],
    mcpServerIdOf: (name) => toolOf(name)?.serverId,
    mcpHintOf: (name) => {
      const tool = toolOf(name);
      return tool ? mcpToolHint(tool) : undefined;
    },
    askMcp: (question) => askMcpCall(scope, question),
    onCall: (note) =>
      ledger.noteDryCall(
        sessionId,
        note.rule ? { ...note, rule: folderAgentRule(note.rule, entry.triggers, home) } : note
      )
  };
  setDryRun(ctx, sessionId, session);
}

/**
 * The user allowed one call in a run chat: when it is a read, the agent's hits
 * grow (`grantSuggestions` turns repeated ones into one broader rule). Writes
 * and deletions are never counted.
 */
export function noteAllowedAsk(
  ctx: DryRunHost,
  sessionId: string,
  call: { name: string; arguments: string }
): void {
  const ledger = agentRunHub(ctx).ledger;
  const run = ledger.get(sessionId);
  const read = run ? classifyAllowedRead(call.name, call.arguments) : undefined;
  if (!run || !read) return;
  const before = ledger.allowedReadsOf(run.projectRoot, run.agent);
  const after = withAllowedRead(before, read);
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    ledger.setAllowedReads(run.projectRoot, run.agent, after);
  }
}

/**
 * The chat's permission dialog, plus one observation: a read the user allowed
 * in an agent's run counts toward a broader grant suggestion.
 */
export function agentAwarePermissionController(
  ctx: DryRunHost,
  scope: { sessionId: string; store: AgentStore }
): PermissionController {
  return {
    parksBatches: true,
    ask: async (toolCall, askReason, lifecycle, askContext) => {
      const answer = await resolveGuiPermissionAsk(scope, toolCall, lifecycle, askContext);
      if (answer.allowed) {
        noteAllowedAsk(ctx, scope.sessionId, toolCall.function);
      }
      return answer;
    }
  };
}
