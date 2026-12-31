/** The title of a tool step, by tool, arguments, phase and outcome. */

import { truncateWithin } from "../../utils/text-utils.js";
import { textPhrase } from "../../display-catalog/render-phrase.js";
import type { StepTitleKey } from "../../display-catalog/step-titles-en.js";
import { resolveMcpRailTitle } from "./mcp-step-phrases.js";
import { railOutcome, resolveRailTitle, stoppedStepTitle } from "./tool-rail-titles.js";
import { resolveShellTaskHandlerName } from "../../tools/shell/shell-task-actions.js";
import type { DisplayPhrase, PresentationPhase } from "../../contracts/presentation-types.js";

/** A step title: a catalog title key, or a phrase (data, or the activity label). */
type ToolTitle = StepTitleKey | DisplayPhrase;

export function resolveToolTitle(
  toolName: string,
  label: DisplayPhrase,
  args: Record<string, unknown>,
  phase: PresentationPhase,
  resultKind?: "vision_attach",
  isError?: boolean,
  /** The command ran and ended on its own, whatever its exit code. */
  ended?: boolean
): ToolTitle {
  const outcome = railOutcome(phase, isError);
  if (outcome === "failed" || outcome === "cancelled") {
    const name = toolName.toLowerCase();
    const action =
      name === "shell_task" ? (resolveShellTaskHandlerName(args.action) ?? name) : name;
    // A background command that ended at once with an error did start.
    const railTool = action === "shell_start" && ended ? "shell_exec" : action;
    return stoppedStepTitle(railTool, outcome, args);
  }
  return resolveActiveTitle(toolName, label, args, phase, resultKind);
}

function resolveActiveTitle(
  toolName: string,
  label: DisplayPhrase,
  args: Record<string, unknown>,
  phase: PresentationPhase,
  resultKind?: "vision_attach"
): ToolTitle {
  const name = toolName.toLowerCase();
  const running = phase === "running" || phase === "pending";
  if (resultKind === "vision_attach") return "attached";

  // Arg-dependent titles stay here; everything else is TOOL_RAIL_TITLES.
  if (name === "shell_task") {
    const actionTool = resolveShellTaskHandlerName(args.action);
    const title = actionTool ? resolveRailTitle(actionTool, phase) : undefined;
    return title ?? (running ? "running_task" : "shell_task");
  }
  if (name.startsWith("mcp_")) return textPhrase(resolveMcpRailTitle(toolName));
  if (name === "edit_document") return running ? "editing_document" : "edited_document";
  if (name === "create_inline_widget") {
    const widgetTitle = typeof args.title === "string" ? args.title.trim() : "";
    if (widgetTitle) return textPhrase(truncateWithin(widgetTitle, 56));
  }

  // Unknown shell_* variants still get the generic Running/Ran treatment.
  if (name.startsWith("shell_")) {
    const fromTable = resolveRailTitle(name, phase);
    if (fromTable) return fromTable;
    return running ? "running" : "ran";
  }

  return resolveRailTitle(name, phase, args) ?? { ...label, capitalize: true };
}
