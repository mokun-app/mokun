/**
 * Harness blocks in the base language: the canonical stop lines
 * (`harness-stop.ts`) and the still-open card's words; the note's own text is
 * `done-arbitration.ts`.
 */

import { renderHarnessNote, renderHarnessStopLine } from "../../harness-stop.js";
import type { HarnessBlockCatalog } from "./harness-block-catalog-types.js";

export const HARNESS_BLOCKS_EN: HarnessBlockCatalog = {
  stop: (code, args) => renderHarnessStopLine({ code, args }),
  openWork: {
    heading: "Still open after this answer",
    more: (n) => `…and ${n} more`,
    status: {
      pending: "open",
      in_progress: "in progress",
      completed: "done",
      cancelled: "cancelled",
      unverified: "not checked"
    }
  },
  note: renderHarnessNote
};
