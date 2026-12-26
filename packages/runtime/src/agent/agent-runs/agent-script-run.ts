// ── Script runs ─────────────────────────────────────────────────────────────
// `mode: script`: the run executes the agent's command through the runtime's
// shell sandbox (`runAgentScript`) — no model call. The chat shows what a
// model-less run can honestly show: the agent's instruction as the opening
// user row and the result as a display-only notice (never an assistant turn).
// Empty stdout is a quiet run; a non-zero exit fails it with the stderr excerpt.
import { truncate } from "../../utils/text-utils.js";
import type { RunChatHost, RunChatScope } from "./run-host-views.js";
import type { ScriptRunResult } from "./script-run.js";

import type { AgentRunLedger } from "./agent-run-ledger.js";
import type { LaunchHost } from "./agent-run-start.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import type { AgentProject } from "./agent-catalog.js";
import { agentRunHub } from "./agent-run-hub.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { clearRunPowers } from "./agent-run-grants.js";

/** @provenance cap Characters of the result a run chat shows. */
const MAX_NOTICE_OUTPUT_CHARS = 20_000;
/** @provenance cap Characters of stderr a failed run records as its reason. */
const MAX_ERROR_CHARS = 300;

function clip(text: string, max: number): string {
  return truncate(text, max, "…");
}

/** The ledger verdict of a finished script. */
export function scriptVerdict(result: ScriptRunResult): {
  status: "completed" | "failed";
  quiet?: true;
  error?: string;
} {
  if (result.failure) return { status: "failed", error: result.failure };
  if (result.exitCode !== 0) {
    const excerpt = clip(result.stderr.trim() || result.stdout.trim(), MAX_ERROR_CHARS);
    return { status: "failed", error: excerpt || `exit ${result.exitCode}` };
  }
  return { status: "completed", ...(result.stdout.trim() === "" ? { quiet: true as const } : {}) };
}

export async function executeScriptRun<S extends RunChatScope>(
  ctx: Pick<RunChatHost<S>, "sessionHost" | "runSessions">,
  input: {
    scope: S;
    ledger: Pick<AgentRunLedger, "update">;
    command: string;
    instruction: string;
    cwd: string;
  }
): Promise<void> {
  const { scope, ledger, command } = input;
  const { sessionId } = scope;
  scope.store.applyUserMessage(input.instruction);
  // The command lives as long as its chat: deleting it or shutting down stops the process.
  const stop = new AbortController();
  const unwatch = ctx.sessionHost.onActivityChange(() => {
    if (scope.disposed) stop.abort();
  });
  const result = await ctx.runSessions
    .runScript({ command, cwd: input.cwd, signal: stop.signal })
    .finally(unwatch);
  if (stop.signal.aborted) {
    ledger.update(sessionId, { status: "cancelled", endedAt: Date.now() });
    return;
  }
  const output = [result.stdout, result.stderr, result.failure ?? ""]
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n");
  scope.store.applyNotice("agent_script_result", {
    command,
    exitCode: result.exitCode,
    output: clip(output, MAX_NOTICE_OUTPUT_CHARS)
  });
  ctx.runSessions.save(scope);
  ledger.update(sessionId, { ...scriptVerdict(result), endedAt: Date.now() });
}

export function runScript<S extends RunChatScope>(
  ctx: LaunchHost<S>,
  input: {
    scope: S;
    sessionId: string;
    entry: AgentCatalogEntry;
    home: AgentProject;
    stopRecording: () => void;
    release: () => void;
  }
): void {
  const { ledger } = agentRunHub(ctx);
  const { sessionId } = input;
  void executeScriptRun(ctx, {
    scope: input.scope,
    ledger,
    command: input.entry.script!,
    instruction: input.entry.prompt,
    cwd: input.home.root
  })
    .catch((error: unknown) => {
      noteSuppressedError("agent-run-launcher.script", error, "best-effort");
      ledger.update(sessionId, {
        status: "failed",
        endedAt: Date.now(),
        error: unknownErrorMessage(error)
      });
    })
    .finally(() => {
      input.stopRecording();
      clearRunPowers(ctx, sessionId);
      input.release();
      ctx.ipcServer.broadcastSessionListUpdated();
    });
}
