/**
 * The small tail extras of a request (thinking-flip family hint, todo list,
 * research latch), written append-only into history.
 */

import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import { messageContentText } from "../../../provider/openai-provider-types.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import {
  controlBytesWrittenThisTurn,
  controlWriteBytes,
  deliverControlsToHistory,
  type ServedControl
} from "../run-control-delivery.js";
import { compareTailVolatility } from "../../../provider/tail-volatility.js";
import { EPHEMERAL_TAIL_BYTE_BUDGET } from "../run-control-pressure.js";
import { prepareControlInjection } from "../../../utils/control-injection.js";
import { renderProviderControlBlock } from "../../../provider/history-message-sanitizer.js";
import { isImplementationActClass } from "../../task-harness/task-harness-act-class.js";
import type { UserActClass } from "../../task-harness/task-harness-types.js";
import type { AssembleContextBudgetInput } from "./context-budget-compaction.js";
import type { OrchestratorHost } from "./types.js";
import type { RunHandleHost } from "../host-run-state.js";
import { buildOrchestratorTodoTailReminder } from "../orchestrator-facade-helpers.js";
import type { RunControlKey } from "../run-control-keys.js";

export function shouldInjectResearchModeTail(input: {
  researchOnlyTurn: boolean;
  actClass?: UserActClass;
}): boolean {
  return input.researchOnlyTurn && !isImplementationActClass(input.actClass);
}

/**
 * `[RESEARCH MODE]` tail. Names only web tools on this request's surface (code
 * mode reaches collection through `web_fetch` mode "collect"); byte-stable for
 * a stable tool block.
 */
export function formatResearchModeTail(offeredToolNames: ReadonlySet<string>): string {
  const calls = ["web_search", "web_fetch", "web_collect"].filter((name) =>
    offeredToolNames.has(name)
  );
  const collectVia =
    !offeredToolNames.has("web_collect") && offeredToolNames.has("web_fetch")
      ? ' (web_fetch mode "collect" for multi-page datasets)'
      : "";
  const how =
    calls.length > 0
      ? `Call ${calls.join(" / ")} when needed${collectVia}, then answer citing sources inline with their labels; the interface lists them, so add no source list. `
      : "Answer citing sources inline with their labels; the interface lists them, so add no source list. ";
  return (
    "[RESEARCH MODE] This is a web/research answer — skip todo-list planning spam. " +
    how +
    "Implementation/build requests in the latest user message override this block."
  );
}

export type TailInput = Pick<
  AssembleContextBudgetInput,
  "researchOnlyTurn" | "actClass" | "toolSpecs" | "modelFamilyTailHint"
>;

export type TailHost = Pick<OrchestratorHost, "acc" | "activeRunControls" | "registry"> &
  OwnerCallbacksHost<"getActiveTodoObligationEpochId" | "getTodos"> &
  RunHandleHost<"controlCanary"> &
  Parameters<typeof deliverControlsToHistory>[0];

function asTailControl(
  canary: string | null,
  key: string,
  content: string,
  commanding: boolean
): ServedControl {
  return {
    key,
    message: renderProviderControlBlock({
      kind: "control",
      content: prepareControlInjection(content, { canary }),
      source: "run-control"
    }),
    commanding
  };
}

/** The tail extras this turn wants (family hint, todo list, research latch), most stable first. */
function collectTailControls(host: TailHost, input: TailInput): ServedControl[] {
  const { researchOnlyTurn, actClass, toolSpecs, modelFamilyTailHint } = input;
  const tails: ServedControl[] = [];
  const canary = host.run.controlCanary;
  if (modelFamilyTailHint) {
    tails.push(asTailControl(canary, "tail:model-family-hint", modelFamilyTailHint, true));
  }
  const effectiveResearchOnlyTurn = shouldInjectResearchModeTail({
    researchOnlyTurn,
    ...(actClass ? { actClass } : {})
  });
  const sessionContextEntry = host.activeRunControls.get("session-context" satisfies RunControlKey);
  const sessionContextHasTodos =
    messageContentText(sessionContextEntry?.message.content).includes("todos:") ?? false;
  const todoTailReminder = buildOrchestratorTodoTailReminder(
    host.owner.getTodos,
    host.owner.getActiveTodoObligationEpochId,
    host.registry,
    { suppress: effectiveResearchOnlyTurn || sessionContextHasTodos }
  );
  if (todoTailReminder) {
    tails.push(asTailControl(canary, "tail:todos", todoTailReminder, false));
  }
  if (effectiveResearchOnlyTurn) {
    const offeredToolNames = new Set([
      ...(toolSpecs ?? []).map((tool) => tool.function.name),
      ...host.acc.inbandTools.map((tool) => tool.name)
    ]);
    tails.push(
      asTailControl(canary, "tail:research-mode", formatResearchModeTail(offeredToolNames), true)
    );
  }
  return tails.sort((a, b) =>
    compareTailVolatility(
      { content: messageContentText(a.message.content) },
      { content: messageContentText(b.message.content) }
    )
  );
}

/**
 * The tail extras share `EPHEMERAL_TAIL_BYTE_BUDGET` with the run controls
 * (TOOL CONTEXT is a named run control) and, like them, are written
 * append-only into history once per content (`run-control-delivery.ts`),
 * never re-served at the end.
 */
export function appendEphemeralTails(
  host: TailHost,
  input: TailInput,
  base: ProviderMessage[]
): ProviderMessage[] {
  const tails = collectTailControls(host, input);
  // The run controls of this turn are already written when the extras are weighed.
  const remaining = Math.max(0, EPHEMERAL_TAIL_BYTE_BUDGET - controlBytesWrittenThisTurn(host));
  const kept: ServedControl[] = [];
  let used = 0;
  for (const tail of tails) {
    const cost = controlWriteBytes(host, tail);
    if (used + cost > remaining) continue;
    kept.push(tail);
    used += cost;
  }
  return deliverControlsToHistory(host, base, kept);
}
