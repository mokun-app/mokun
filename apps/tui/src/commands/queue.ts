/** Follow-ups that wait for the run to end: send one now, change it, take it back. */

import {
  composerQueueSteerBlock,
  composerQueueSteerFailure,
  type ComposerQueueItemView
} from "../../../tauri-gui/src/application/composer-queue.js";

import { holdQueuedMessage } from "../../../tauri-gui/src/application/composer-queue-actions.js";
import type { App } from "../app.js";
import { original } from "../runtime/sanitize.js";
import { nextToSteer, type QueueActions } from "../ui/queue.js";
import { isRecord } from "./values.js";
import { SETTLE_MS } from "../ui/panel.js";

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
    edit: (item) => {
      const { id } = item;
      app.compose(
        "Editing a queued message",
        original(item).text,
        (text) => app.call("updateComposerQueue", { id, text }),
        id === null ? {} : { over: holdQueuedMessage(app.store, id) }
      );
    },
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

/** Takes the message queued last back into the prompt; false when none can be changed. */
export function editLastQueued(app: App): boolean {
  const last = app.view().composerQueue.findLast((item) => item.id !== null && !item.steer);
  if (last) queueActions(app).edit(last);
  return last !== undefined;
}

/** The message just queued, as soon as the queue shows it; null when the run ended before. */
function queuedMessage(
  app: App,
  text: string,
  before: ReadonlySet<string | null>
): Promise<ComposerQueueItemView | null> {
  return new Promise((resolve) => {
    let stop: (() => void) | undefined;
    const look = (): boolean => {
      const view = app.view();
      const item = view.composerQueue.find(
        (entry) => !before.has(entry.id) && original(entry).text.trim() === text.trim()
      );
      if (!item && view.stream.scalars.generating === true) return false;
      stop?.();
      resolve(item ?? null);
      return true;
    };
    if (!look()) stop = app.store.subscribe(look);
  });
}

/** A message for the run that works; resolves once the agent reads it after its current step. */
export async function sendIntoRun(app: App, text: string): Promise<void> {
  const before = new Set(app.view().composerQueue.map((item) => item.id));
  const result = await app.store.sendMessage(text);
  if (!result.ok) {
    // What was not sent is not lost.
    if (!app.prompt?.getExpandedText()) app.prompt?.setText(text);
    throw new Error(result.reason ?? "The message was not accepted");
  }
  if (!result.queued) return;
  const item = await queuedMessage(app, text, before);
  // One that cannot be let in is sent when the run ends.
  if (item?.id && composerQueueSteerBlock(item) === null) await steer(app, item.id);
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
  // The list stays open: an escape right after would reach the run and stop it.
  const acts = (act: (item: ComposerQueueItemView) => void) => (_row: unknown, index: number) => {
    const item = shown[index];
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
