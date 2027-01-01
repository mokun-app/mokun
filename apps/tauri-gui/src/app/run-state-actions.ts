/** What the transcript rows read of the run in flight, and the stop of one of its commands. */

import { selectGenerating, type ChatStore, type ChatStoreView } from "../application/chat-store.js";
import { showToast } from "../application/toast-store.js";
import { readHarnessInlineNotice } from "../features/chat/HarnessInlineNotice.js";
import { uiText } from "../i18n/ui-text.js";
import { shellTaskApiFor } from "./shell-task-api.js";

/** The rail re-renders when its actions change, so one store keeps one stop. */
const stops = new WeakMap<ChatStore, (taskId: string) => Promise<boolean>>();

function stopCommandOf(chatStore: ChatStore): (taskId: string) => Promise<boolean> {
  const known = stops.get(chatStore);
  if (known) return known;
  const shell = shellTaskApiFor(chatStore);
  const stop = (taskId: string): Promise<boolean> =>
    shell.kill(taskId).then(
      () => true,
      () => {
        showToast(uiText("chat.turn.stopCommandFailed"), { isError: true });
        return false;
      }
    );
  stops.set(chatStore, stop);
  return stop;
}

/** In flight (no edit/regenerate), the note under the newest answer, and the stop of one command. */
export function runStateActions(
  chatStore: ChatStore,
  view: ChatStoreView
): {
  generating: boolean;
  harnessInlineNotice: string | null;
  stopCommand: (taskId: string) => Promise<boolean>;
} {
  return {
    generating: selectGenerating(view),
    harnessInlineNotice: readHarnessInlineNotice(view.stream.scalars.harnessInlineNotice),
    stopCommand: stopCommandOf(chatStore)
  };
}
