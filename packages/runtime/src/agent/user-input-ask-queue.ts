/**
 * Park owner of the runtime→GUI question channel (`pendingUserInput`).
 *
 * Every asker — `request_user_input`, MCP elicitation, skill-hook consent,
 * run-goal confirm, stack clarification, parallel sub-agents — parks here.
 * Questions are serialized FIFO on the shared `interaction-slot-queue`
 * mechanism (the next one is shown when the current one settles), and a
 * resolution is id-checked: an answer naming another question's id is
 * rejected as stale instead of landing on whatever is visible now. A queued
 * question is never auto-answered; stop settles every waiter as cancelled
 * (`null`), which askers treat as "no answer", never as approval.
 */

import type { AgentStore } from "./store/agent-store.js";
import type {
  AgentState,
  PendingUserInputResolution,
  PendingUserInputStep,
  PendingUserInputStepAnswer
} from "./store/agent-store-types.js";
import { createInteractionSlotQueue } from "./interaction-slot-queue.js";

export type ParkedUserInput = NonNullable<AgentState["pendingUserInput"]>;

export interface UserInputAskRequest {
  id: string;
  steps: PendingUserInputStep[];
}

const queue = createInteractionSlotQueue<ParkedUserInput>({
  read: (store) => store.getState().pendingUserInput,
  write: (store, entry) => store.setPendingUserInput(entry),
  clear: (store) => store.clearPendingUserInput()
});

/** The parked entry showing `steps[stepIndex]` (flat mirrors for clients that read only those). */
export function userInputStepEntry(
  base: Pick<ParkedUserInput, "id" | "steps" | "collected" | "resolve">,
  stepIndex: number
): ParkedUserInput {
  const step = base.steps[stepIndex] ?? base.steps[0]!;
  return {
    id: base.id,
    steps: base.steps,
    stepIndex,
    collected: base.collected,
    ...(step.kind ? { kind: step.kind } : {}),
    question: step.question,
    ...(step.reason ? { reason: step.reason } : {}),
    options: step.options,
    allowFreeform: step.allowFreeform,
    ...(step.multiSelect ? { multiSelect: true } : {}),
    ...(step.placeholder ? { placeholder: step.placeholder } : {}),
    ...(step.tree ? { tree: step.tree } : {}),
    ...(step.allowFiles !== undefined ? { allowFiles: step.allowFiles } : {}),
    ...(step.allowDirectories !== undefined ? { allowDirectories: step.allowDirectories } : {}),
    ...(step.formFields ? { formFields: step.formFields } : {}),
    resolve: base.resolve
  };
}

/** Wire ids must be unique among parked questions, or id-checked resolution could misroute. */
function uniqueWireId(store: AgentStore, requested: string): string {
  const taken = new Set(queue.waiting(store).map((entry) => entry.id));
  const head = store.getState().pendingUserInput;
  if (head) taken.add(head.id);
  if (!taken.has(requested)) return requested;
  let suffix = 2;
  while (taken.has(`${requested}#${suffix}`)) suffix += 1;
  return `${requested}#${suffix}`;
}

/**
 * Park a question and wait for its answer. Resolves `null` when the question
 * has no steps, is cancelled, or the run stops.
 */
export function parkUserInputAsk(
  store: AgentStore,
  request: UserInputAskRequest
): Promise<PendingUserInputResolution | null> {
  return new Promise((resolve) => {
    if (request.steps.length === 0) {
      resolve(null);
      return;
    }
    const id = uniqueWireId(store, request.id);
    queue.enqueue(store, {
      entry: userInputStepEntry({ id, steps: request.steps, collected: [], resolve }, 0)
    });
  });
}

/**
 * Settle the visible question `id` and show the next queued one. Returns false
 * (and settles nothing) when `id` is not the visible question.
 */
export function completeUserInputAsk(
  store: AgentStore,
  id: string,
  result: PendingUserInputResolution | null
): boolean {
  const current = store.getState().pendingUserInput;
  if (!current || current.id !== id) return false;
  current.resolve(result);
  queue.advance(store);
  return true;
}

/**
 * After an answer, what the person asked for: `next` shows the following step, `submit` sends the
 * whole questionnaire. A client that names neither answers each step as it is shown: the last
 * answer then settles the question.
 */
export type UserInputStepThen = "next" | "submit";

function stepIdAt(current: ParkedUserInput, index: number): string {
  return current.steps[index]?.id ?? `step_${index + 1}`;
}

/** The answers in step order, one per answered step: a step answered again keeps its latest answer. */
function upsertAnswer(
  current: ParkedUserInput,
  answer: PendingUserInputStepAnswer
): PendingUserInputStepAnswer[] {
  const byStep = new Map(current.collected.map((entry) => [entry.stepId, entry]));
  byStep.set(answer.stepId, answer);
  return current.steps.flatMap((step, index) => {
    const entry = byStep.get(stepIdAt(current, index)) ?? byStep.get(step.id);
    return entry ? [entry] : [];
  });
}

/**
 * Record the visible question's answer for its current step, then move as `then` asks: on to the
 * next step, or send everything (`submit`; a step still unanswered keeps the question open on it).
 * Returns false when `submit` found a step without an answer.
 */
export function answerUserInputStep(
  store: AgentStore,
  current: ParkedUserInput,
  answer: Omit<PendingUserInputStepAnswer, "stepId">,
  then?: UserInputStepThen
): boolean {
  const collected = upsertAnswer(current, {
    stepId: stepIdAt(current, current.stepIndex),
    ...answer
  });
  const last = current.stepIndex >= current.steps.length - 1;
  if (then === "submit" || (then === undefined && last)) {
    const missing = current.steps.findIndex(
      (_, index) => !collected.some((entry) => entry.stepId === stepIdAt(current, index))
    );
    if (missing < 0) {
      completeUserInputAsk(store, current.id, { answers: collected });
      return true;
    }
    store.setPendingUserInput(userInputStepEntry({ ...current, collected }, missing));
    return false;
  }
  const nextIndex = Math.min(current.stepIndex + 1, current.steps.length - 1);
  store.setPendingUserInput(userInputStepEntry({ ...current, collected }, nextIndex));
  return true;
}

/** Show the step before the visible one, its answer kept so it can be changed. */
export function stepBackUserInput(store: AgentStore, current: ParkedUserInput): void {
  if (current.stepIndex === 0) return;
  store.setPendingUserInput(userInputStepEntry(current, current.stepIndex - 1));
}

/** The answer already given for the visible step, if the person went back to it. */
export function answeredUserInputStep(
  current: ParkedUserInput
): PendingUserInputStepAnswer | undefined {
  const id = stepIdAt(current, current.stepIndex);
  return current.collected.find((entry) => entry.stepId === id);
}

/** Stop / session cancel — every parked question resolves `null`, not only the visible one. */
export function cancelAllUserInputAsks(store: AgentStore): void {
  queue.drain(store, (entry) => entry.resolve(null));
}

export function pendingUserInputQueueDepth(store: AgentStore): number {
  return queue.depth(store);
}
