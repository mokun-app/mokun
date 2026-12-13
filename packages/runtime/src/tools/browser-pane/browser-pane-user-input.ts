/**
 * What the user does in the pane: input events, in arrival order, and the
 * answers to the prompts the pane shows.
 */

import type { BrowserPaneAgentActivity } from "./browser-pane-activity.js";
import type { BrowserPaneDrive } from "./browser-pane-drive.js";
import type { BrowserPaneInputLane } from "./browser-pane-input-lane.js";
import type { BrowserPaneLifecycle } from "./browser-pane-lifecycle.js";
import type { BrowserPanePicker } from "./browser-pane-picker.js";
import type { BrowserPanePromptAnswer } from "./browser-pane-prompts.js";
import { NO_PAGE_ERROR } from "./browser-pane-tabs.js";
import type { BrowserPaneInputOutcome, BrowserPaneUserInput } from "./browser-pane-types.js";
import type { BrowserWorkflowRecorder } from "./browser-pane-workflows.js";

export interface PaneUserInputParts {
  life: BrowserPaneLifecycle;
  /** The user's input order. */
  input: BrowserPaneInputLane;
  picker: BrowserPanePicker;
  drive: BrowserPaneDrive;
  activity: BrowserPaneAgentActivity;
  recorder: BrowserWorkflowRecorder;
}

/** One user input event, after the ones before it; a copy / cut answers with the selection. */
export function routeUserInput(
  parts: PaneUserInputParts,
  event: BrowserPaneUserInput,
  notify: () => void
): Promise<BrowserPaneInputOutcome> {
  const { life, input, picker, drive, activity, recorder } = parts;
  drive.noteInput(event, { agentActing: activity.acting, picking: picker.active });
  return input.inOrder(async () => {
    const session = life.live();
    if (!session) return {};
    life.arm();
    const outcome = await input.dispatch(session, picker, event, notify);
    if (!picker.active) recorder.addUserInput(event, life.live()?.url);
    return outcome;
  });
}

/** The user's answer to the page prompt the pane shows (`BrowserPaneState.prompt`). */
export function answerPanePrompt(
  life: BrowserPaneLifecycle,
  id: string,
  answer: BrowserPanePromptAnswer
): Promise<{ ok: boolean; error?: string }> {
  const session = life.live();
  if (!session) return Promise.resolve({ ok: false, error: NO_PAGE_ERROR });
  life.arm();
  return session.prompts.answer(id, answer);
}
