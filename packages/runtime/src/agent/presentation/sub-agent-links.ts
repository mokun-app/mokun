/**
 * Restore-time link between sub-agent tool steps and their runs, for sessions
 * recorded before a step carried `subAgentId` and a run `spawnToolCallId`.
 * The live path links them when the run starts (`AgentEventBridge.linkSubAgentStep`).
 */
import type { StoreMessage } from "../../contracts/store-message.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import type {
  MessagePresentation,
  SubAgentRunPresentation,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";

const SUB_AGENT_TOOLS = new Set(["spawn_subagent", "subagent_task"]);

function namedAgent(args: Record<string, unknown> | undefined): string | undefined {
  const named = [args?.agent_id, args?.to].find((value) => typeof value === "string");
  return named?.trim().toLowerCase() || undefined;
}

function findNamedRun(
  runs: readonly { index: number; run: SubAgentRunPresentation }[],
  key: string,
  before: number
): SubAgentRunPresentation | undefined {
  const matches = runs.filter(
    ({ run }) => run.agentId.toLowerCase() === key || run.name.toLowerCase() === key
  );
  return (matches.findLast(({ index }) => index < before) ?? matches[0])?.run;
}

/**
 * A spawn owns the unclaimed fresh run started with its brief, else the nearest one: the run
 * record is stored when the child starts, usually before the spawn's own result row.
 */
function spawnedRun(
  args: Record<string, unknown> | undefined,
  index: number,
  runs: readonly { index: number; run: SubAgentRunPresentation }[],
  claimed: Set<SubAgentRunPresentation>
): SubAgentRunPresentation | undefined {
  const fresh = runs.filter(({ run }) => !run.resumed && !claimed.has(run));
  const brief = typeof args?.prompt === "string" ? args.prompt.trim() : "";
  const byBrief = brief ? fresh.find(({ run }) => run.brief.trim() === brief) : undefined;
  if (byBrief) return byBrief.run;
  const nearest = fresh.reduce<(typeof fresh)[number] | undefined>(
    (best, entry) =>
      !best || Math.abs(entry.index - index) < Math.abs(best.index - index) ? entry : best,
    undefined
  );
  return nearest?.run;
}

/** The run an old tool step belongs to: a spawn the run it started, a task the run it names. */
function runFor(
  message: StoreMessage,
  args: Record<string, unknown> | undefined,
  index: number,
  runs: readonly { index: number; run: SubAgentRunPresentation }[],
  claimed: Set<SubAgentRunPresentation>
): SubAgentRunPresentation | undefined {
  if (message.toolName === "spawn_subagent") {
    return message.isError === true ? undefined : spawnedRun(args, index, runs, claimed);
  }
  const key = namedAgent(args);
  return key ? findNamedRun(runs, key, index) : undefined;
}

/**
 * A sub-agent tool row that names no run yet. Its run may be stored in an earlier turn, so a
 * partial read needs the rows before it to link it.
 */
export function lacksSubAgentLink(message: StoreMessage): boolean {
  if (message.role !== "tool" || !message.toolName || message.audience === "control") return false;
  return SUB_AGENT_TOOLS.has(message.toolName) && !message.presentation?.subAgentId;
}

export function backfillSubAgentLinks(messages: readonly StoreMessage[]): StoreMessage[] {
  const runs = messages.flatMap((message, index) =>
    message.subAgentRun ? [{ index, run: message.subAgentRun }] : []
  );
  if (runs.length === 0) return [...messages];
  const callArgs = new Map<string, Record<string, unknown>>();
  for (const message of messages) {
    for (const call of message.toolCalls ?? []) {
      callArgs.set(call.id, parseNormalizedToolArguments(call.function.arguments));
    }
  }
  const claimed = new Set<SubAgentRunPresentation>();
  const spawnCallOf = new Map<SubAgentRunPresentation, string>();
  const linked = new Map<string, string>();
  const next = messages.map((message, index) => {
    const presentation = message.presentation;
    if (message.role !== "tool" || !message.toolCallId || !message.toolName) return message;
    if (message.audience === "control") return message;
    if (!SUB_AGENT_TOOLS.has(message.toolName) || !presentation) return message;
    const args = callArgs.get(message.toolCallId);
    const run = runFor(message, args, index, runs, claimed);
    if (!run) return message;
    if (message.toolName === "spawn_subagent") {
      claimed.add(run);
      spawnCallOf.set(run, message.toolCallId);
    }
    linked.set(message.toolCallId, run.agentId);
    if (presentation.subAgentId === run.agentId) return message;
    const patched: MessagePresentation = { ...presentation, subAgentId: run.agentId };
    return { ...message, presentation: patched };
  });
  return next.map((message) => {
    const run = message.subAgentRun;
    const call = run ? spawnCallOf.get(run) : undefined;
    if (run && call && !run.spawnToolCallId) {
      return { ...message, subAgentRun: { ...run, spawnToolCallId: call } };
    }
    const steps = message.turnPresentation?.steps;
    if (
      !steps?.some((step) => step.toolCallId && !step.subAgentId && linked.has(step.toolCallId))
    ) {
      return message;
    }
    const patched: TurnStepSnapshot[] = steps.map((step) => {
      const agentId = step.toolCallId && !step.subAgentId ? linked.get(step.toolCallId) : undefined;
      return agentId ? { ...step, subAgentId: agentId } : step;
    });
    return { ...message, turnPresentation: { ...message.turnPresentation!, steps: patched } };
  });
}
