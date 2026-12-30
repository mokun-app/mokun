// What a `mokun exec` run was not allowed to do: nobody is there to answer.

import {
  completePermissionAsk,
  completeUserInputAsk,
  type AgentState,
  type StoreMessage
} from "@mokun/runtime";

import type { ExecOptions } from "./headless-exec-args.js";
import { headlessRefusal } from "./headless-permission.js";
import type { SessionScope } from "./gui/session-scope.js";

export interface Refusal {
  /** `tool: why`, as `permission_denials` lists it. */
  text: string;
  /** What would let the call run next time. */
  remedy: string;
  toolCallIds: string[];
}

type PermissionAsk = NonNullable<AgentState["pendingPermission"]>;

/** The runtime opens every refused call's result with this (`formatPermissionRejection`). */
const REFUSAL_MARK = "[permission denied";

/** Refusals that are no one's verdict on the call: a replaced ask, a call without a command. */
const NOT_A_REFUSAL = ["superseded", "malformed shell call"].map(
  (kind) => `${REFUSAL_MARK}: ${kind}]`
);

/** Characters of a refusal's own text that name it. @provenance design */
const REASON_CHARS = 160;

function remedyFor(ask: PermissionAsk): string {
  if (ask.forced === true) return "no option allows it, approve it in the app";
  if (ask.safetyWarning) return "allow with --dangerously-skip-sandbox";
  if (ask.modeOnly) return "allow with --permission-mode accept-edits or full-auto";
  return "allow with --allowed-tools or --dangerously-skip-sandbox";
}

function askRefusal(ask: PermissionAsk): Refusal {
  return {
    text: `${ask.toolName}: ${ask.reason}`,
    remedy: remedyFor(ask),
    toolCallIds: [ask.toolCallId, ...(ask.batch?.toolCallIds ?? [])]
  };
}

/** Answer whatever the run asks — there is no one to ask. */
export function answerAsksHeadless(
  scope: SessionScope,
  options: Pick<ExecOptions, "dangerouslySkipSandbox">,
  denied: string[],
  refusals: Refusal[] = []
): () => void {
  // Answering an ask fires the store while that ask still stands: it is answered once.
  let answered: PermissionAsk | undefined;
  return scope.store.subscribe((state) => {
    const permission = state.pendingPermission;
    if (permission && permission !== answered) {
      answered = permission;
      // A forced ask is the user's own decision: the flag never answers it.
      if (options.dangerouslySkipSandbox && permission.forced !== true) {
        completePermissionAsk(scope.store, true);
      } else {
        const refusal = askRefusal(permission);
        denied.push(refusal.text);
        refusals.push(refusal);
        completePermissionAsk(scope.store, headlessRefusal(permission.forced === true));
      }
    }
    const input = state.pendingUserInput;
    if (input) {
      const step = input.steps[input.stepIndex];
      const accept =
        step?.id === "run_goal" ? step.options.find((option) => option.id !== "keep") : undefined;
      completeUserInputAsk(
        scope.store,
        input.id,
        accept && step
          ? { answers: [{ stepId: step.id, answer: accept.label, optionId: accept.id }] }
          : null
      );
    }
  });
}

/** Calls a rule or the mode refused without asking: only their result says so. */
export function unaskedRefusals(
  messages: readonly StoreMessage[],
  asked: readonly Refusal[]
): Refusal[] {
  const known = new Set(asked.flatMap((refusal) => refusal.toolCallIds));
  return messages.flatMap((message) => {
    if (message.role !== "tool" || known.has(message.toolCallId ?? "")) return [];
    const body = message.modelText ?? message.text;
    if (!body.startsWith(REFUSAL_MARK) || NOT_A_REFUSAL.some((mark) => body.startsWith(mark))) {
      return [];
    }
    // The first line says why; what follows is addressed to the model.
    const why = body.split("\n", 1)[0]!.replace(/\s+/g, " ").slice(0, REASON_CHARS).trim();
    return [
      {
        text: `${message.toolName ?? "tool"}: ${why}`,
        remedy: "see --permission-mode and --disallowed-tools",
        toolCallIds: message.toolCallId ? [message.toolCallId] : []
      }
    ];
  });
}

/** One line naming what was refused and what would allow it. */
export function refusalLine(refusals: readonly Refusal[]): string {
  const parts = refusals.map((refusal) => `${refusal.text} (${refusal.remedy})`);
  return `[mokun exec] refused: ${[...new Set(parts)].join("; ").replace(/\s+/g, " ")}`;
}
