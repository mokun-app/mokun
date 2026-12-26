import type { ServingClass } from "../task-harness/task-harness-types.js";
import { resolveSubAgentExploreBudgetForServingClass } from "../policy/harness-strictness.js";

export function resolveSubAgentExploreBudget(servingClass: ServingClass): number {
  return resolveSubAgentExploreBudgetForServingClass(servingClass);
}
