/** Which plan item each step of the live rail ran under (`TurnStepSnapshot.todo`). */

import { filterTodosForActiveEpoch } from "./todo-obligation-scope.js";
import { toolCallWritesTodoList } from "../../tools/tool-effects.js";
import type { TodoItem } from "../../tools/todo.js";
import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";
import type { TurnStepTodo } from "../../contracts/turn-group-types.js";

/** Where a plan stands: the item in progress, and how many are done. */
export interface PlanProgress {
  active: TurnStepTodo | undefined;
  done: number;
}

/**
 * The plan of the active submit, whose first item in progress is what a step that starts now runs
 * under; an earlier submit's plan is history.
 */
export function planProgress(
  todos: readonly TodoItem[],
  activeEpochId: string | null
): PlanProgress {
  const plan = filterTodosForActiveEpoch(todos, activeEpochId);
  const active = plan.find((todo) => todo.status === "in_progress");
  return {
    active: active && { id: active.id, content: active.content },
    done: plan.filter((todo) => todo.status === "completed").length
  };
}

const isPlanUpdate = (step: TurnStepSnapshot): boolean =>
  step.phase === "completed" &&
  step.toolName !== undefined &&
  toolCallWritesTodoList(step.toolName);

function stamped(step: TurnStepSnapshot, todo: TurnStepTodo | undefined): TurnStepSnapshot {
  const { todo: _prior, ...rest } = step;
  return todo ? { ...rest, todo } : rest;
}

export class PlanStamps {
  /** Items done when the plan was last updated. */
  private done: number | undefined;

  constructor(private readonly plan?: () => PlanProgress) {}

  /** A turn starts: what is done by now was not its work. */
  begin(): void {
    this.done = this.plan?.().done;
  }

  /** What a step that starts now carries. */
  now(): Pick<TurnStepSnapshot, "todo"> {
    const active = this.plan?.().active;
    return active ? { todo: active } : {};
  }

  /**
   * The steps once the plan update at `at` has settled. It re-stamps itself and the tool steps its
   * model call streamed after it: they arrived before the update named the item they run under. An
   * update that ends several items at once says that the work since the last one was for all of
   * them, so no single item names that work.
   */
  afterUpdate(
    steps: readonly TurnStepSnapshot[],
    at: number,
    sameCall: ReadonlySet<string>
  ): TurnStepSnapshot[] {
    const { active, done } = this.plan?.() ?? { active: undefined, done: 0 };
    const ended = done - (this.done ?? done);
    this.done = done;
    const last = steps.slice(0, at).findLastIndex(isPlanUpdate);
    return steps.map((step, index) => {
      if (index >= at) return sameCall.has(step.id) ? stamped(step, active) : step;
      return ended > 1 && index >= last ? stamped(step, undefined) : step;
    });
  }
}
