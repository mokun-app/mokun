/**
 * What a shell task has printed so far, reported to the rail step of the call
 * that waits on it (`display-catalog/tool-progress.ts`): the user watches a build or a
 * test run instead of a silent row. Presentation only — the model reads the
 * task through its own result and `shell_task`. A command that keeps the user
 * waiting also names itself, so a client can offer to stop just this one.
 */

import { LIVE_OUTPUT_MAX_CHARS } from "../../../../agent/presentation/live-step-fields.js";
import { reportToolProgress } from "../../../../display-catalog/tool-progress.js";
import { shellOutputTotalChars } from "../../../shell/shell-output-window.js";
import type { ShellTask } from "../../../shell/shell-task-types.js";
import { readModelShellWindow } from "../../../shell/terminal-text.js";

/**
 * Raw characters read per report. A terminal session's raw stream is longer
 * than what ends up on screen (colour escapes, progress redraws), so the read
 * reaches further back than the step shows.
 * @provenance design
 */
const LIVE_TAIL_RAW_CHARS = 8 * LIVE_OUTPUT_MAX_CHARS;

/**
 * How long a command runs before its row offers to stop it: most commands end
 * sooner, and a button that comes and goes on each of them is noise.
 * @provenance design
 */
export const STOP_OFFER_AFTER_MS = 3_000;

/**
 * A reporter for one waiting call: each invocation reports the task's newest
 * output when it printed since the last one, and once that it can be stopped.
 * Returns how long until it has something to report without new output.
 */
export function shellLiveOutputReporter(): (task: ShellTask) => number {
  let reportedChars = 0;
  let offered = false;
  return (task) => {
    const total = shellOutputTotalChars(task);
    const untilOffer = task.startedAt + STOP_OFFER_AFTER_MS - Date.now();
    const offers = !offered && untilOffer <= 0;
    if (total !== reportedChars || offers) {
      reportToolProgress({
        ...(total !== reportedChars
          ? { output: readModelShellWindow(task, total - LIVE_TAIL_RAW_CHARS).text }
          : {}),
        ...(offers ? { shellTaskId: task.id } : {})
      });
    }
    reportedChars = total;
    offered ||= offers;
    return offered ? Number.POSITIVE_INFINITY : untilOffer;
  };
}
