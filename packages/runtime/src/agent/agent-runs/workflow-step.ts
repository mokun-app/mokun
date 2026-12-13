/**
 * An agent definition's `workflow` names an Ablauf (a stored browser workflow,
 * `tools/browser-pane/browser-pane-workflows.ts`) its run starts with. The run
 * replays it through the `browser` tool's own `run_workflow` action, so the
 * replay, its approvals and the run's grants are the ones a chat has: the
 * definition adds a line to the run prompt, never a second runner or store.
 */

/** Added to the run prompt of an `agent`-mode definition that names an Ablauf; the name is data (JSON-quoted). */
export function workflowRunInstruction(workflow: string): string {
  return `First step: replay the saved browser workflow ${JSON.stringify(workflow)} by calling the browser tool with action "run_workflow" and workflow set to that name. If it fails or stops, say so in your answer; otherwise continue with the task above.`;
}
