/**
 * How a recorded change is worded on the wire, for the undo history
 * (`designPageHistory`) and the version list (`listDesignPageVersions`) alike:
 * who made it and what kind of change it was — facts, never a sentence.
 */

import { runAuthor } from "../../checkpoints/checkpoint-file-history.js";
import type { UserChangeKind } from "../../checkpoints/checkpoint-types.js";
import type { DesignPageChange } from "../protocol/design.js";

interface RecordedChange {
  user?: boolean;
  change?: UserChangeKind;
}

/** `run` for Mokun's work, else what the user did; an undo, redo or restore all put an earlier state back (`restore`). */
export function changeKind(change: RecordedChange): DesignPageChange["kind"] {
  if (runAuthor(change) !== "user") return "run";
  if (change.change === "tweak") return "tweak";
  return change.change === "restore" || change.change === "undo" || change.change === "redo"
    ? "restore"
    : "edit";
}
