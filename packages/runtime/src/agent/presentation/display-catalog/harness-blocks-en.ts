/**
 * Harness blocks in the base language: the canonical stop lines and still-open
 * note themselves (`harness-stop.ts`, `done-arbitration.ts`) — one spelling.
 */

import { renderOpenWorkNote } from "../../done-arbitration.js";
import { renderHarnessNote, renderHarnessStopLine } from "../../harness-stop.js";
import type { HarnessBlockCatalog } from "./harness-block-catalog-types.js";

export const HARNESS_BLOCKS_EN: HarnessBlockCatalog = {
  stop: (code, args) => renderHarnessStopLine({ code, args }),
  openWork: renderOpenWorkNote,
  note: renderHarnessNote
};
