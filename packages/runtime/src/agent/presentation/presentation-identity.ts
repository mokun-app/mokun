/**
 * Identity reuse for presentation values. The patch plane (`messagesDelta`,
 * `liveTurnDelta`) detects change by reference, so a rebuilt-but-equal value
 * must be swapped back for the prior object or every flush re-ships it.
 */
import { isDeepStrictEqual } from "node:util";
import type { TurnFilesChangedSummary } from "../../contracts/presentation-types.js";
import type { TurnGroup } from "../../contracts/turn-group-types.js";

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  return left.every((item, index) => item === right[index]);
}

/**
 * Shallow equality for flat presentation records (steps, message
 * presentations): same own keys, values `===`, primitive arrays element-wise.
 */
export function shallowEqualPresentationRecord(left: object, right: object): boolean {
  if (left === right) return true;
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  if (leftKeys.length !== Object.keys(rightRecord).length) return false;
  return leftKeys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(rightRecord, key) &&
      sameValue(leftRecord[key], rightRecord[key])
  );
}

/** Prior `filesChanged` when the rebuilt summary carries the same per-file counts. */
export function reuseFilesChangedSummary(
  previous: TurnFilesChangedSummary | undefined,
  next: TurnFilesChangedSummary | undefined
): TurnFilesChangedSummary | undefined {
  if (!previous || !next) return next;
  if (
    previous.totalAdditions !== next.totalAdditions ||
    previous.totalDeletions !== next.totalDeletions ||
    previous.files.length !== next.files.length
  ) {
    return next;
  }
  const same = previous.files.every((file, index) =>
    shallowEqualPresentationRecord(file, next.files[index]!)
  );
  return same ? previous : next;
}

/** Prior `groups` when the rebuilt list says the same: a header that did not change is not re-shipped. */
export function reuseTurnGroups(
  previous: TurnGroup[] | undefined,
  next: TurnGroup[] | undefined
): TurnGroup[] | undefined {
  return previous && next && isDeepStrictEqual(previous, next) ? previous : next;
}
