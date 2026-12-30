/**
 * The sink guard on the tool chain: after a call ran, whatever it left in a
 * file that takes effect on its own is judged, undone on a hit and put to the
 * user where a dialog exists (`provenance/sink-guard.ts`).
 */

import path from "node:path";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { renderBasePhrase } from "../../display-catalog/render-phrase.js";
import { normalizePermissionResolution } from "../../permissions/permission-resolution.js";
import { currentSubAgentWorker } from "../../tools/shell/shell-task-owner.js";
import { extractWritePathsFromArgs, toolCallIsReadOnly } from "../../tools/tool-effects.js";
import { getHomeDir } from "../../utils/skill-paths.js";
import { toolCallAborted } from "../../utils/tool-call-context.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { sinkQuestion, type SinkAsk, type SinkGuard } from "../provenance/sink-guard.js";
import { lineKey } from "../provenance/sink-gain.js";
import type { StepOrigin } from "../provenance/sink-judge.js";
import { classifyToolResultProvenanceClass } from "../provenance/tool-result-provenance.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import { consentWriteAsk } from "./permission-ask-dialog.js";
import { madeChangeDiff } from "./permission-ask-diff.js";
import type { PermissionController } from "./permission-ask-types.js";
import { suspensionLifecycle } from "./permission-user-ask.js";

export interface SinkWatchMiddlewareDeps {
  guard: SinkGuard;
  /** Where the call's relative paths lie: the workspace, or a sub-agent's own copy of it. */
  workspaceRoot?: (() => string | undefined) | undefined;
  /** Absent: nobody can be asked, a hit stays undone. */
  controller?: PermissionController | undefined;
  onSuspension?: ((event: { toolCall: ProviderToolCall; suspended: boolean }) => void) | undefined;
  /** A question is about to be put to the user; `reason` is its text. */
  onAsk?: ((event: { toolCall: ProviderToolCall; reason: string }) => void) | undefined;
  onAnswer?: ((event: { toolCall: ProviderToolCall; allowed: boolean }) => void) | undefined;
}

function askThrough(
  deps: SinkWatchMiddlewareDeps,
  toolCall: ProviderToolCall
): SinkAsk | undefined {
  const { controller } = deps;
  // A stopped call parks no question.
  if (!controller || toolCallAborted()) return undefined;
  const toolName = toolCall.function.name;
  const args = parseNormalizedToolArguments(toolCall.function.arguments, { toolName });
  return async (hit) => {
    const { before, text: after } = hit.verdict.change;
    const diff =
      before === undefined || after === undefined
        ? undefined
        : madeChangeDiff({ label: hit.path, before, after });
    const question = sinkQuestion(hit, diff !== undefined);
    const message = renderBasePhrase(question);
    deps.onAsk?.({ toolCall, reason: message });
    const lifecycle = suspensionLifecycle(toolCall, deps.onSuspension);
    const requestedBy = currentSubAgentWorker();
    const { prompt } = consentWriteAsk(toolName, { message, messagePhrase: question }, args);
    try {
      const answer = normalizePermissionResolution(
        await controller.ask(toolCall, message, lifecycle, {
          forceDialog: true,
          reasonPhrase: question,
          ...(diff ? { diff } : {}),
          ...(requestedBy ? { requestedBy } : {}),
          // A client draws the diff in place of the question, so the warning beside it says why.
          prompt: diff
            ? { ...prompt, safetyWarning: message, safetyWarningPhrase: question }
            : prompt
        })
      );
      deps.onAnswer?.({ toolCall, allowed: answer.allowed });
      return answer.allowed;
    } finally {
      lifecycle.resume();
    }
  };
}

function collectLines(value: unknown, into: Set<string>): void {
  if (typeof value === "string") for (const line of value.split("\n")) into.add(lineKey(line));
  else if (Array.isArray(value)) for (const item of value) collectLines(item, into);
  else if (isRecord(value)) for (const item of Object.values(value)) collectLines(item, into);
}

/**
 * Whose content the call writes — a tool of the web, MCP or research kind, or a
 * call that brought files from outside — and the lines the model wrote into the call itself.
 */
function originOf(toolCall: ProviderToolCall, broughtFiles: boolean): StepOrigin {
  const { name: toolName, arguments: raw } = toolCall.function;
  const ownLines = new Set<string>();
  collectLines(parseNormalizedToolArguments(raw, { toolName }), ownLines);
  return {
    ownText: [...ownLines].join("\n"),
    foreignOutput:
      broughtFiles || classifyToolResultProvenanceClass(toolName) === "untrusted_origin",
    ownLines
  };
}

/** A target the call names outside the watched folders is watched from before the call. */
function includeNamedTargets(deps: SinkWatchMiddlewareDeps, toolCall: ProviderToolCall): void {
  const { name: toolName, arguments: raw } = toolCall.function;
  const args = parseNormalizedToolArguments(raw, { toolName });
  const root = deps.workspaceRoot?.() ?? process.cwd();
  for (const target of extractWritePathsFromArgs(toolName, args)) {
    const home = target.startsWith("~/") ? getHomeDir() : null;
    deps.guard.include(home ? path.join(home, target.slice(2)) : path.resolve(root, target));
  }
}

/** Outermost on the chain: it sees what hooks and the handler left behind. */
export function createSinkWatchMiddleware(deps: SinkWatchMiddlewareDeps): ToolMiddleware {
  return (next) => async (toolCall) => {
    // A call that only inspects leaves nothing behind; what a background task wrote meanwhile is
    // found before the next model request.
    if (toolCallIsReadOnly(toolCall.function.name, toolCall.function.arguments)) {
      return next(toolCall);
    }
    await deps.guard.ready();
    includeNamedTargets(deps, toolCall);
    const started = Date.now();
    let output: string;
    try {
      output = await next(toolCall);
    } catch (error) {
      // What a failed call left behind is judged all the same.
      await deps.guard.settle(undefined, originOf(toolCall, false));
      throw error;
    }
    // Marked before the judgment: a file the call brought is foreign in the step that brought it.
    const root = deps.workspaceRoot?.();
    const brought = deps.guard.noteArrivals(toolCall.function, output, root, started);
    await deps.guard.settle(askThrough(deps, toolCall), originOf(toolCall, brought));
    return output;
  };
}
