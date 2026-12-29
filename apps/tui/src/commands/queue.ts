/** Follow-ups that wait for the run to end: send one now, change it, take it back. */

import {
  composerQueueSteerFailure,
  type ComposerQueueItemView
} from "../../../tauri-gui/src/application/composer-queue.js";

import type { App } from "../app.js";
import { SETTLE_MS } from "../boxes.js";
import { original } from "../runtime/sanitize.js";
import { nextToSteer, type QueueActions } from "../ui/queue.js";
import { isRecord } from "./values.js";

/** Lets the running agent read the message after its current step. */
async function steer(app: App, id: string): Promise<void> {
  const outcome = await app.store.executeRaw("steerComposerQueue", { id });
  if (outcome.kind !== "ok") throw new Error(outcome.message);
  const answer = isRecord(outcome.result) ? outcome.result : {};
  if (answer.success === false) {
    const reason = typeof answer.reason === "string" ? answer.reason : undefined;
    throw new Error(composerQueueSteerFailure(reason));
  }
}

export function queueActions(app: App): QueueActions {
  return {
    steer: ({ id }) => {
      if (id !== null) app.attempt(() => steer(app, id));
    },
    edit: (item) =>
      app.compose("Editing a queued message", original(item).text, (text) =>
        app.call("updateComposerQueue", { id: item.id, text })
      ),
    remove: ({ id }) =>
      app.attempt(() => app.call("clearComposerQueue", id === null ? undefined : { id })),
    all: () => openQueue(app)
  };
}

/** Enter with nothing typed: the next message that may goes to the agent now. */
export function steerNext(app: App): void {
  const next = nextToSteer(app.view().composerQueue);
  // A second enter right behind the first one belongs to the message just sent.
  if (next && Date.now() - next.queuedAt >= SETTLE_MS) queueActions(app).steer(next);
}

export function openQueue(app: App): void {
  const actions = queueActions(app);
  // What the list shows: a message can leave the queue between a frame and a key.
  let shown: readonly ComposerQueueItemView[] = [];
  const live = () => {
    shown = app.view().composerQueue;
    return shown.map((item) => ({
      label: item.text,
      hint: item.steer ? "steering" : "queued",
      run: () => actions.edit(item)
    }));
  };
  const acts = (act: (item: ComposerQueueItemView) => void) => (_row: unknown, index: number) => {
    const item = shown[index];
    app.closeAll();
    if (item) act(item);
  };
  app.list({
    title: "Queue",
    items: live(),
    live,
    empty: "Nothing queued",
    keys: [
      { key: "ctrl+s", label: "send now", run: acts(actions.steer) },
      { key: "ctrl+d", label: "remove", run: acts(actions.remove) }
    ]
  });
}
