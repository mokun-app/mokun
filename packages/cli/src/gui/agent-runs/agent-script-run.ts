// ── Script runs ─────────────────────────────────────────────────────────────
// `mode: script`: the run executes the agent's command through the runtime's
// shell sandbox (`runAgentScript`) — no model call. The chat shows what a
// model-less run can honestly show: the agent's instruction as the opening
// user row and the result as a display-only notice (never an assistant turn).
// Empty stdout is a quiet run; a non-zero exit fails it with the stderr excerpt.
import { runAgentScript, type ScriptRunResult } from "@mokun/runtime";

import type { GuiRuntimeContext } from "../gui-runtime-context.js";
import { saveSessionScope } from "../session-persist.js";
import type { SessionScope } from "../session-scope.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";

/** @provenance cap Characters of the result a run chat shows. */
const MAX_NOTICE_OUTPUT_CHARS = 20_000;
/** @provenance cap Characters of stderr a failed run records as its reason. */
const MAX_ERROR_CHARS = 300;

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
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

export async function executeScriptRun(
  ctx: GuiRuntimeContext,
  input: {
    scope: SessionScope;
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
  const result = await runAgentScript({ command, cwd: input.cwd, signal: stop.signal }).finally(
    unwatch
  );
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
  saveSessionScope(ctx, scope);
  ledger.update(sessionId, { ...scriptVerdict(result), endedAt: Date.now() });
}
