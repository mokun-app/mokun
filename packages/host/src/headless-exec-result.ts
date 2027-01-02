// The result of a `mokun exec` run: the answer, or its JSON record.

import { mainPickOf, type AgentState, type StoreMessage } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui/gui-runtime-context.js";
import type { SessionScope } from "./gui/session-scope.js";
import type { ExecOptions } from "./headless-exec-args.js";
import { scriptText } from "./headless-stream.js";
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

/**
 * What a run said at its end, read from its own messages alone: a continued chat holds the
 * answers of earlier runs, and a run that failed before it answered has none to give. A check at
 * the end can send a run back to work after it reported; the report stands and what follows only
 * adds to it, so both are the answer. A text beside tool calls is a remark on the way.
 */
export function runEnding(
  produced: readonly StoreMessage[],
  exitCode: number
): { answers: StoreMessage[]; error?: string } {
  const notice = commandNotice(produced);
  const answers = notice
    ? [notice]
    : produced.filter(
        (message) =>
          message.role === "assistant" && message.text.trim() && !message.toolCalls?.length
      );
  const failure = produced.findLast((message) => message.isError && message.role !== "tool");
  return {
    answers,
    ...(exitCode !== 0 && failure ? { error: failure.text } : {})
  };
}

export function execResult(
  ctx: GuiRuntimeContext,
  run: FinishedRun,
  refusals: readonly Refusal[]
): Record<string, unknown> & { result: string } {
  const { scope, exitCode, outcome, startedAt, before } = run;
  const state = scope.store.getState();
  const { answers, error } = runEnding(newMessages(run), exitCode);
  const { provider, model } = mainPickOf(ctx, scope.store);
  const ledger = state.usageLedger !== before.usageLedger ? state.usageLedger : undefined;
  const usage = ledger ? runUsage(ledger.thisSubmit) : {};
  return {
    type: "result",
    outcome: outcome ?? "unknown",
    exit_code: exitCode,
    session_id: scope.sessionId,
    duration_ms: Date.now() - startedAt,
    result: answers
      .map((answer) => scriptText(answer, scope.controller.workspaceRoot).trim())
      .join("\n\n"),
    ...(error ? { error } : {}),
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    ...(Object.keys(usage).length > 0 ? { usage } : {}),
    ...(refusals.length > 0 ? { permission_denials: refusals.map((entry) => entry.text) } : {})
  };
}

/** What a command that runs outside any turn (`/compact`) says: its notice. */
function commandNotice(produced: readonly StoreMessage[]): StoreMessage | undefined {
  if (produced.some((message) => message.role !== "system")) return undefined;
  return produced.findLast((message) => message.noticeKind?.startsWith("compaction_"));
}

/** How such a command ended; it leaves no run outcome. Undefined when the prompt was none. */
export function commandOutcome(
  before: readonly StoreMessage[],
  after: readonly StoreMessage[]
): "completed" | "failed" | undefined {
  const known = new Set(before.map((message) => message.id));
  const last = commandNotice(after.filter((message) => !known.has(message.id)));
  if (!last) return undefined;
  return last.noticeKind === "compaction_done" ? "completed" : "failed";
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
  const { error } = runEnding(produced, run.exitCode);
  if (error) io.say(`[mokun exec] ${error}`);
}
