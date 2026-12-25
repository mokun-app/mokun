/** The one write path for run controls: classify, collapse repeats, store. */

import type { ProviderControlBlock } from "./phases/types.js";
import type { RunControlEntry } from "./phases/run-control-types.js";
import type { ControlSignalKind } from "./control-arbitration.js";
import { resolveControlSignal } from "./control-arbitration.js";
import { prepareControlInjection } from "../../utils/control-injection.js";
import { renderProviderControlBlock } from "../../provider/history-message-sanitizer.js";
import { recordRunControlLifecycle } from "./run-control-lifecycle.js";
import {
  enforceAutoKeyedRunControlCap,
  isAutoKeyedRunControl,
  runControlBytes
} from "./run-control-pressure.js";
import type { RunControlHost, RunControlOptions } from "./run-controls.js";

export function makeRunControlEntry(
  control: ProviderControlBlock,
  signal?: RunControlEntry["signal"]
): RunControlEntry {
  const entry: RunControlEntry = {
    control,
    message: renderProviderControlBlock(control),
    timesServed: 0,
    ...(signal ? { signal } : {})
  };
  return entry;
}

/**
 * A byte-identical re-set is a no-op only for an entry that is still live and
 * has the same lifetime: re-setting would reset `timesServed` and re-log a
 * `set` for text the model already saw — the thrash the family collapse
 * prevents. A resolved entry (retired, waiting for the next pass), an expiring
 * one (re-setting is how a TTL is extended, or how a non-expiring statement
 * replaces a ttl one) and a new `isResolved` predicate all need the replacement.
 */
function isNoOpReset(
  existing: RunControlEntry,
  content: string,
  options: RunControlOptions | undefined
): boolean {
  if (existing.message.content !== content || existing.resolved) return false;
  const existingExpires = existing.oneShot === true || existing.ttlTurns !== undefined;
  const newExpires = options?.oneShot === true || options?.ttlTurns !== undefined;
  if (existingExpires || newExpires) return false;
  return options?.isResolved === undefined || options.isResolved === existing.isResolved;
}

/**
 * Classifies once, collapses repeats of the same family, and stores the signal
 * — it does **not** decide who speaks: that is `arbitrateControlSet` at serve
 * time, so nothing is ever deleted on behalf of a control that then gets
 * suppressed itself.
 */
export function applyRunControl(
  host: RunControlHost,
  key: string,
  content: string,
  options?: RunControlOptions,
  family?: ControlSignalKind
): RunControlEntry | undefined {
  // Classify on the bare harness body — wrapping would hide the `[MARKER]` prefix.
  const signal = resolveControlSignal({ key, content, family });
  content = prepareControlInjection(content, { canary: host.run.controlCanary });

  // Repeat collapse: the newest statement of a family replaces the older one.
  // Auto-keyed emitters (`post-effect:N` mints a fresh key every call) cannot
  // get this from key equality, so `[AUTO VERIFY — 2]` and `[AUTO VERIFY — 5]`
  // would stack in the tail and re-prefill on every turn.
  // Informational notes are context payloads, not commands: two different
  // hook contexts must both survive. Only families that *tell the model what
  // to do* collapse, because restating a command is the problem.
  if (signal.kind !== "informational_note") {
    for (const [existingKey, existing] of [...host.activeRunControls]) {
      if (existingKey === key) continue;
      if (existing.signal?.familyKey === signal.familyKey) {
        recordRunControlLifecycle(host, "supersede", existingKey, existing.signal.kind, undefined, {
          bytes: runControlBytes(existing),
          delivered: existing.timesServed > 0,
          reason: "newer_family_member"
        });
        host.activeRunControls.delete(existingKey);
      }
    }
  }

  // `withRunControls` re-serves the whole map on EVERY tool-loop turn, so the
  // same text under a second key costs a full re-prefill of that block per turn
  // and says nothing new (a contract block repeated under
  // several keys is the typical case).
  //
  // Only a genuinely new, non-expiring key is deduplicated: re-setting an
  // existing key must still refresh it, and oneShot/ttl entries keep their own
  // lifecycle (re-setting them is how a TTL gets extended).
  const isNewKey = !host.activeRunControls.has(key);
  const expires = options?.oneShot === true || options?.ttlTurns !== undefined;
  const existingEntry = host.activeRunControls.get(key);
  if (existingEntry && isNoOpReset(existingEntry, content, options)) return existingEntry;
  if (isNewKey && !expires) {
    for (const existing of host.activeRunControls.values()) {
      if (existing.message.content === content) {
        recordRunControlLifecycle(host, "dedupe", key, signal.kind, undefined, {
          bytes: runControlBytes(existing),
          delivered: existing.timesServed > 0,
          reason: "identical_active_control"
        });
        return undefined;
      }
    }
  }
  const entry = makeRunControlEntry({ kind: "control", content, source: "run-control" }, signal);
  if (options?.oneShot) entry.oneShot = true;
  if (options?.ttlTurns !== undefined) entry.ttlTurns = options.ttlTurns;
  if (options?.isResolved) entry.isResolved = options.isResolved;
  // Map#set does not refresh insertion order for an existing key. Remove the
  // old entry first so ties in serve-time arbitration really go to the newest
  // statement (and so its lifecycle starts from a fresh entry).
  host.activeRunControls.delete(key);
  host.activeRunControls.set(key, entry);
  if (isAutoKeyedRunControl(key)) {
    enforceAutoKeyedRunControlCap(host);
  }
  recordRunControlLifecycle(host, "set", key, signal.kind, undefined, {
    bytes: runControlBytes(entry),
    delivered: false,
    text:
      typeof entry.message.content === "string"
        ? entry.message.content
        : JSON.stringify(entry.message.content)
  });
  return entry;
}
