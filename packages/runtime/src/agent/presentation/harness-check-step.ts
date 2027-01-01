/** The live rail row of a check the harness runs on its own. It belongs to no call and is never stored. */
import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";
import type { ToolProgressUpdate } from "../../display-catalog/tool-progress.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { openedToolStep, progressedToolStep } from "./live-tool-steps.js";

const HARNESS_CHECK_ID = "harness_check";
const CHECK_TOOL = "workspace_verify_project";

export function harnessCheckStep(
  prior: TurnStepSnapshot | undefined,
  progress: ToolProgressUpdate
): TurnStepSnapshot {
  const open =
    prior ??
    openedToolStep(
      HARNESS_CHECK_ID,
      {
        input: { toolCallId: HARNESS_CHECK_ID, toolName: CHECK_TOOL },
        presentation: buildToolPresentation({
          toolName: CHECK_TOOL,
          phase: "running",
          startedAt: Date.now()
        }),
        browser: {},
        streamActivity: undefined
      },
      {}
    );
  return progressedToolStep(open, progress)?.step ?? open;
}
