/**
 * What a shell task has printed so far, reported to the rail step of the call
 * that waits on it (`display-catalog/tool-progress.ts`): the user watches a build or a
 * test run instead of a silent row. Presentation only — the model reads the
 * task through its own result and `shell_task`.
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
 * A reporter for one waiting call: each invocation reports the task's newest
 * output when it printed since the last one, and is free otherwise.
 */
export function shellLiveOutputReporter(): (task: ShellTask) => void {
  let reportedChars = 0;
  return (task) => {
    const total = shellOutputTotalChars(task);
    if (total === reportedChars) return;
    reportedChars = total;
    reportToolProgress({ output: readModelShellWindow(task, total - LIVE_TAIL_RAW_CHARS).text });
  };
}
