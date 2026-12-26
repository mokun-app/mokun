/** The model's view of shell tasks: which it may see, and that it has seen them. */

import { type ShellTask } from "../../../shell/shell-task-manager.js";
import { getShellManager } from "../../../shell/shell-task-registry.js";

/**
 * Model-facing task lookup: the user's inspector terminal is never visible to
 * (or controllable by) the model. Looking at a task records that the model has
 * seen its current state.
 */
export function getModelVisibleTask(workspaceRoot: string, taskId: string): ShellTask | undefined {
  const task = getShellManager(workspaceRoot).get(taskId);
  return task && task.origin !== "inspector" ? task : undefined;
}

export function noteModelObserved(workspaceRoot: string, task: ShellTask): void {
  getShellManager(workspaceRoot).markObservedByModel(task.id);
}
