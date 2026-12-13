/**
 * The live prose view of a streamed assistant channel: the text OUTSIDE call
 * blocks (`CALL_BLOCK_DELIMITERS`).
 *
 * Stream checks that judge the model's *writing* — repetition spirals — must
 * not read a call's arguments: a data table, a code body or a list of rows
 * repeats by nature. Native tool calls never reach the text channels, so those
 * checks skip them for free; an in-band or leaked call rides in the content (or
 * reasoning) stream and needs this view to get the same treatment, whatever
 * the dialect.
 *
 * Incremental and O(new text): a partial opening delimiter is held back until
 * it resolves, and inside a block only the closer is searched for, across
 * chunk boundaries. An unterminated block contributes nothing.
 */

import { CALL_BLOCK_DELIMITERS } from "./inband-extract.js";
import { longestHeldBack } from "./inband-scanner.js";

const OPEN_TOKENS = CALL_BLOCK_DELIMITERS.map((delimiter) => delimiter.open);

export class CallBlockProseFilter {
  /** Source chars consumed so far (absolute offset into the channel). */
  private consumed = 0;
  /** Held-back tail that may still grow into an opening delimiter. */
  private held = "";
  /** Closer of the block the stream is inside, if any. */
  private close: string | undefined;
  /** Last `close.length - 1` chars inside the block, for a split closer. */
  private insideTail = "";

  get consumedChars(): number {
    return this.consumed;
  }

  /** Feed newly streamed text; returns the prose it releases. */
  push(delta: string): string {
    if (!delta) return "";
    this.consumed += delta.length;
    let rest = this.held + delta;
    this.held = "";
    let prose = "";
    while (rest) {
      if (this.close) {
        const haystack = this.insideTail + rest;
        const closeAt = haystack.indexOf(this.close);
        if (closeAt === -1) {
          this.insideTail = haystack.slice(-(this.close.length - 1));
          return prose;
        }
        rest = rest.slice(closeAt + this.close.length - this.insideTail.length);
        this.close = undefined;
        this.insideTail = "";
        continue;
      }
      let openAt = -1;
      let opened: (typeof CALL_BLOCK_DELIMITERS)[number] | undefined;
      for (const delimiter of CALL_BLOCK_DELIMITERS) {
        const index = rest.indexOf(delimiter.open);
        if (index !== -1 && (openAt === -1 || index < openAt)) {
          openAt = index;
          opened = delimiter;
        }
      }
      if (opened) {
        prose += rest.slice(0, openAt);
        rest = rest.slice(openAt + opened.open.length);
        this.close = opened.close;
        continue;
      }
      const heldBack = longestHeldBack(rest, OPEN_TOKENS);
      prose += rest.slice(0, rest.length - heldBack);
      this.held = rest.slice(rest.length - heldBack);
      return prose;
    }
    return prose;
  }
}
