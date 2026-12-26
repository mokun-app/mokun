/** The companion form of the state snapshot: no Mac location in it. */

import {
  companionPathLabel,
  companionPathScope,
  scrubCompanionValue,
  scrubCompanionValueOnce,
  type CompanionPathScope
} from "./companion-path-scrub.js";
import type { StateSnapshot } from "./state-snapshot-types.js";

const companionDialogs = new WeakMap<object, { signature: string; result: object }>();

/** The companion form of one dialog object, the same object while the dialog stays (the patch differ compares identity). */
function projectedOnce<T extends object>(
  dialog: T,
  scope: CompanionPathScope,
  project: (dialog: T, scope: CompanionPathScope) => T
): T {
  const held = companionDialogs.get(dialog);
  if (held && held.signature === scope.signature) return held.result as T;
  const result = project(dialog, scope);
  companionDialogs.set(dialog, { signature: scope.signature, result });
  return result;
}

/** What the phone's approval chip reads: the ask's text without a Mac location, a remember target as a label. */
function companionPermission(
  ask: NonNullable<StateSnapshot["pendingPermission"]>,
  scope: CompanionPathScope
): NonNullable<StateSnapshot["pendingPermission"]> {
  const { rememberPathPrefix, ...rest } = ask;
  const scrubbed = scrubCompanionValue(rest, scope);
  if (rememberPathPrefix === undefined) return scrubbed;
  const label = companionPathLabel(rememberPathPrefix, scope);
  // The phone sends the folder back as the label it saw (`companion-remember.ts`).
  return {
    ...scrubbed,
    rememberPathPrefix: label,
    presentation: {
      ...scrubbed.presentation,
      alwaysOptions: scrubbed.presentation.alwaysOptions.map((option) =>
        option.kind === "path" ? { ...option, value: label } : option
      )
    }
  };
}

/** A question without its folder tree or file pickers: the phone cannot pick a Mac path. */
function companionUserInput(
  ask: NonNullable<StateSnapshot["pendingUserInput"]>,
  scope: CompanionPathScope
): NonNullable<StateSnapshot["pendingUserInput"]> {
  const { tree: _tree, allowFiles: _files, allowDirectories: _directories, ...rest } = ask;
  return scrubCompanionValue(rest, scope);
}

/** Snapshot fields the companion projection shapes by hand; the rest only pass the scrubber. */
const COMPANION_SHAPED_FIELDS: ReadonlySet<string> = new Set([
  "workspaceRoot",
  "workingFolder",
  "workspaceSummary",
  "gitStrip",
  "pendingPermission",
  "pendingUserInput",
  "agentsStatus"
]);

/**
 * The snapshot a companion client reads: the state of the focused chat with no
 * Mac location in it. Fields that ARE a location are named by their folder;
 * the ask dialogs keep what a chip needs (command, segments, prefixes, safety,
 * purpose) with a label as the remember target; every other field passes the
 * structural scrubber (known roots only), once per object so unchanged fields
 * stay identical for the patch differ.
 */
export function projectSnapshotForCompanion(
  snapshot: StateSnapshot,
  scope: CompanionPathScope = companionPathScope([])
): StateSnapshot {
  const out: StateSnapshot = { ...snapshot };
  for (const [key, value] of Object.entries(snapshot)) {
    if (COMPANION_SHAPED_FIELDS.has(key) || typeof value !== "object" || value === null) continue;
    const scrubbed: unknown = Array.isArray(value)
      ? scrubArrayOnce(value, scope)
      : scrubCompanionValueOnce<unknown>(value, scope);
    Object.assign(out, { [key]: scrubbed });
  }
  const { gitStrip, pendingPermission, pendingUserInput } = snapshot;
  return {
    ...out,
    workspaceRoot: companionPathLabel(snapshot.workspaceRoot, scope),
    workingFolder:
      snapshot.workingFolder === null ? null : companionPathLabel(snapshot.workingFolder, scope),
    workspaceSummary: scrubCompanionValue(snapshot.workspaceSummary, scope),
    gitStrip: gitStrip ? { ...gitStrip, root: gitStrip.repoName } : gitStrip,
    pendingPermission:
      pendingPermission && projectedOnce(pendingPermission, scope, companionPermission),
    pendingUserInput: pendingUserInput && projectedOnce(pendingUserInput, scope, companionUserInput)
  };
}

/** A list field (the transcript) row by row, so one new message scrubs one row. */
function scrubArrayOnce(list: readonly unknown[], scope: CompanionPathScope): readonly unknown[] {
  let changed = false;
  const mapped = list.map((item) => {
    const next = scrubCompanionValueOnce(item, scope);
    if (next !== item) changed = true;
    return next;
  });
  return changed ? mapped : list;
}
