// The result of a `mokun exec` run: the answer, or its JSON record.

import {
  authoredAnswerText,
  mainPickOf,
  plainFileReferences,
  type AgentState,
  type StoreMessage
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui/gui-runtime-context.js";
import type { SessionScope } from "./gui/session-scope.js";
import type { ExecOptions } from "./headless-exec-args.js";
import { refusalLine, unaskedRefusals, type Refusal } from "./headless-exec-refusals.js";

export interface FinishedRun {
  scope: SessionScope;
  exitCode: number;
  outcome: string | undefined;
  startedAt: number;
  /** The chat as it was before this run. */
  before: Pick<AgentState, "messages" | "usageLedger">;
  asked: readonly Refusal[];
}

/**
 * This run's token usage as the ledger holds it; what no provider reported is left out. A cost of
 * nothing cannot be told from a price nobody knows, so it is left out too.
 */
export function runUsage(
  usage: NonNullable<AgentState["usageLedger"]>["thisSubmit"]
): Record<string, unknown> {
  const named: Array<[string, number | boolean | undefined]> = [
    ["prompt_tokens", usage.promptTokens],
    ["completion_tokens", usage.completionTokens],
    ["cached_tokens", usage.cachedTokens],
    ["cache_write_tokens", usage.cacheWriteTokens],
    ["reasoning_tokens", usage.reasoningTokens],
    ["cost_usd", usage.costUsd || undefined],
    ["cost_estimated", usage.costUsd ? usage.costEstimated : undefined]
  ];
  return Object.fromEntries(named.filter(([, value]) => value !== undefined));
}

function newMessages(run: FinishedRun): StoreMessage[] {
  const known = new Set(run.before.messages.map((message) => message.id));
  return run.scope.store.getState().messages.filter((message) => !known.has(message.id));
}

export function execResult(
  ctx: GuiRuntimeContext,
  run: FinishedRun,
  refusals: readonly Refusal[]
): Record<string, unknown> & { result: string } {
  const { scope, exitCode, outcome, startedAt, before } = run;
  const state = scope.store.getState();
  // Scripts get the answer as the model wrote it, without the display's citation and file links.
  const answer = [...state.messages].reverse().find((message) => message.role === "assistant");
  const { provider, model } = mainPickOf(ctx, scope.store);
  const ledger = state.usageLedger !== before.usageLedger ? state.usageLedger : undefined;
  const usage = ledger ? runUsage(ledger.thisSubmit) : {};
  return {
    type: "result",
    outcome: outcome ?? "unknown",
    exit_code: exitCode,
    session_id: scope.sessionId,
    duration_ms: Date.now() - startedAt,
    result: answer
      ? plainFileReferences(authoredAnswerText(answer), scope.controller.workspaceRoot)
      : "",
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    ...(Object.keys(usage).length > 0 ? { usage } : {}),
    ...(refusals.length > 0 ? { permission_denials: refusals.map((entry) => entry.text) } : {})
  };
}

/** The result line (stream-json / json), or the final text with the refusals on stderr. */
export function writeExecResult(
  ctx: GuiRuntimeContext,
  options: Pick<ExecOptions, "outputFormat">,
  run: FinishedRun,
  io: { write: (line: unknown) => void; say: (line: string) => void }
): void {
  const produced = newMessages(run);
  const refusals = [...run.asked, ...unaskedRefusals(produced, run.asked)];
  const result = execResult(ctx, run, refusals);
  if (options.outputFormat !== "text") return io.write(result);
  process.stdout.write(`${result.result.trim()}\n`);
  if (refusals.length > 0) io.say(refusalLine(refusals));
  const failure = produced.findLast((message) => message.isError && message.role !== "tool");
  if (run.exitCode !== 0 && failure) io.say(`[mokun exec] ${failure.text}`);
}
