import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";

/** Beside the queue's title: the next message while the list is closed, else when the queue sends. */
export function QueueHint({
  queue,
  expanded
}: {
  queue: ReadonlyArray<{ text: string; steer?: boolean | undefined }>;
  expanded: boolean;
}): JSX.Element | null {
  if (!expanded) return <>{queue[0]?.text || uiText("chat.queue.attachmentOnly")}</>;
  // A message taken into the running turn does not wait for its end.
  if (queue.some((item) => item.steer)) return null;
  return <>{uiText("composer.queueHint")}</>;
}
