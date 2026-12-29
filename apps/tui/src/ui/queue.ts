/** The messages that wait while a run works, in the prompt's own box as on the desktop. */

import { visibleWidth } from "@earendil-works/pi-tui";

import {
  composerQueueSteerBlock,
  composerQueueSteerHint,
  type ComposerQueueItemView
} from "../../../tauri-gui/src/application/composer-queue.js";
import { uiText } from "../../../tauri-gui/src/i18n/ui-text.js";

import { fit, padTo } from "./lines.js";
import type { Row, Spot } from "./rows.js";
import { paint } from "./theme.js";

/** Messages shown at once; the rest is counted. @provenance design */
const SHOWN = 3;
/** Columns between two words that can be clicked. @provenance design */
const GAP = 3;
/** Columns of the message kept beside them. @provenance design */
const MIN_TEXT = 12;

export interface QueueActions {
  steer(item: ComposerQueueItemView): void;
  edit(item: ComposerQueueItemView): void;
  remove(item: ComposerQueueItemView): void;
  all(): void;
}

/** The one that enter sends now: the first the runtime lets into the run. */
export const nextToSteer = (
  queue: readonly ComposerQueueItemView[]
): ComposerQueueItemView | undefined =>
  queue.find((item) => composerQueueSteerBlock(item) === null);

interface Word {
  text: string;
  key: string;
  click?: () => void;
}

/** What can be done with a message, or why nothing can. */
function wordsOf(item: ComposerQueueItemView, byEnter: boolean, actions: QueueActions): Word[] {
  const block = composerQueueSteerBlock(item);
  const send = uiText("chat.queue.steer");
  const state = item.steer ? uiText("chat.queue.steering") : composerQueueSteerHint(block);
  return [
    block === null
      ? { text: byEnter ? `⏎ ${send}` : send, key: "steer", click: () => actions.steer(item) }
      : { text: state, key: "state" },
    ...(item.steer ? [] : [{ text: "Edit", key: "edit", click: () => actions.edit(item) }]),
    { text: "✕", key: "remove", click: () => actions.remove(item) }
  ];
}

function messageOf({ text, attachmentCount }: ComposerQueueItemView): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (!attachmentCount) return line;
  return `${line || uiText("chat.queue.attachmentOnly")} ${paint.muted(`⎘ ${attachmentCount}`)}`;
}

function itemRow(lead: string, item: ComposerQueueItemView, words: Word[], width: number): Row {
  const size = (all: readonly Word[]) =>
    all.reduce((sum, { text }) => sum + visibleWidth(text) + GAP, 0);
  const used = visibleWidth(lead) + MIN_TEXT;
  // On a narrow window the words give way from the left; what is left out is in /queue.
  while (words.length > 1 && used + size(words) > width) words = words.slice(1);
  let text = padTo(lead + messageOf(item), Math.max(0, width - size(words)));
  const spots: Spot[] = [];
  for (const word of words) {
    text += " ".repeat(GAP);
    if (word.click) {
      const key = `queue:${item.id ?? ""}:${word.key}`;
      const from = visibleWidth(text);
      spots.push({ key, click: word.click, from, width: visibleWidth(word.text) });
    }
    text += word.click ? word.text : paint.muted(word.text);
  }
  return { text: fit(text, width), spots };
}

/** `enter`: nothing is typed, so that enter means the queue. */
export function queueRows(
  queue: readonly ComposerQueueItemView[],
  width: number,
  enter: boolean,
  actions: QueueActions
): Row[] {
  if (!queue.length) return [];
  const label =
    queue.length > 1
      ? uiText("chat.queue.headerCount", { n: queue.length })
      : uiText("chat.queue.header");
  const next = enter ? nextToSteer(queue) : undefined;
  const indent = " ".repeat(visibleWidth(label) + 2);
  const rows = queue.slice(0, SHOWN).flatMap((item, at): Row[] => {
    const lead = at === 0 ? `${paint.muted(label)}  ` : indent;
    const row = itemRow(lead, item, wordsOf(item, item === next, actions), width);
    const refused = item.steerBlockedReason;
    return refused ? [row, { text: paint.warning(fit(indent + refused, width)) }] : [row];
  });
  const hidden = queue.length - SHOWN;
  if (hidden > 0) {
    const text = paint.muted(fit(`${indent}+${hidden} more · /queue`, width));
    rows.push({ text, hit: { key: "queue:all", click: () => actions.all() } });
  }
  return rows;
}
