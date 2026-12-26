/**
 * How a completed turn's answer ends, as data (WP4.2b): the stop code and the
 * harness-authored blocks inside the answer — the stop line and the still-open
 * note — so clients can be shown them in their UI language. Decoded once where
 * the turn completes, from the harness's own canonical text only: the stop line
 * the producer put into a blocked answer, and the note this run itself wrote.
 */

import type { HarnessTextBlock, TurnEnding } from "../../contracts/agent-state.js";
import { decodeOpenWorkNote } from "../done-arbitration.js";
import {
  decodeHarnessStop,
  renderHarnessNote,
  type HarnessNote
} from "../../display-catalog/harness-stop.js";

export function resolveTurnEnding(
  text: string,
  options: { blocked: boolean; openWorkNote: string; notes?: readonly HarnessNote[] }
): TurnEnding {
  const stop = options.blocked ? decodeHarnessStop(text) : undefined;
  const blocks: HarnessTextBlock[] = [];
  if (stop?.args) blocks.push({ kind: "stop", code: stop.code, args: stop.args });
  const note = options.openWorkNote ? decodeOpenWorkNote(options.openWorkNote) : undefined;
  if (note && text.includes(options.openWorkNote)) blocks.push({ kind: "open_work", ...note });
  for (const note of options.notes ?? []) {
    if (text.includes(renderHarnessNote(note))) blocks.push({ kind: "note", ...note });
  }
  return {
    ...(stop ? { stopCode: stop.code } : {}),
    ...(blocks.length > 0 ? { harnessBlocks: blocks } : {})
  };
}
