/** The whole diff, output and failure of a tool row, which the light wire holds back. */

import type { ChatMessage } from "../../../tauri-gui/src/domain/presentation.js";
import { isRecord } from "../../../tauri-gui/src/domain/is-record.js";

import { forDisplay } from "../runtime/sanitize.js";

export interface StepFullText {
  diff?: string;
  output?: string;
  failure?: string;
}

/** A `fetchMessageDetails` result, ready to draw. */
function readFullText(result: unknown): StepFullText {
  const message = isRecord(result) && isRecord(result.message) ? forDisplay(result.message) : {};
  const text: StepFullText = {};
  for (const key of ["diff", "output", "failure"] as const) {
    const value = (message as Record<string, unknown>)[key];
    if (typeof value === "string") text[key] = value;
  }
  return text;
}

export class StepDetails {
  // By row object: a patched row is a new object and is asked again.
  private readonly loaded = new WeakMap<ChatMessage, StepFullText>();
  private readonly asked = new WeakSet<ChatMessage>();

  constructor(
    private readonly fetch: (messageId: string) => Promise<unknown>,
    private readonly redraw: () => void
  ) {}

  /** What is loaded for this row; the first ask starts loading it. */
  of(message: ChatMessage): StepFullText | undefined {
    if (!this.asked.has(message)) {
      this.asked.add(message);
      void this.fetch(message.id).then(
        (result) => {
          this.loaded.set(message, readFullText(result));
          this.redraw();
        },
        () => {} // The preview stays on screen.
      );
    }
    return this.loaded.get(message);
  }
}
