// ── Agent trigger state ─────────────────────────────────────────────────────
// Whether an agent's triggers can fire: the user's pause, the next slot, the
// notify mode its triggers imply.
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import { canonicalPathKey } from "./agent-trust.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";
import { nextOccurrence } from "../sub-agent/schedule.js";
import { hostTimeZone } from "./host-time-zone.js";
import type { TrustHost, AgentProject } from "./agent-catalog.js";
import { agentTrustOf } from "./agent-consent.js";
import { type NotifyMode, effectiveNotifyMode } from "../sub-agent/quiet-run.js";

/** The ledger's key for the user's pause of one agent: canonical run root, source, name. */
export function agentPauseKey(
  root: string,
  entry: Pick<AgentCatalogEntry, "source" | "name">
): string {
  return `${canonicalPathKey(root)}\n${entry.name.toLowerCase()}\n${entry.source}`;
}

/**
 * Whether the user paused this agent. The pause lives user-side (the ledger),
 * never in a repository file a clone could pre-pause or un-pause; a user
 * agent's own `paused` key is only the initial value until the user decides.
 */
export function agentOwnPaused(
  ledger: Pick<AgentRunLedger, "pausedOf"> | undefined,
  root: string,
  entry: Pick<AgentCatalogEntry, "source" | "name" | "paused">
): boolean {
  const decided = ledger?.pausedOf(agentPauseKey(root, entry));
  if (decided !== undefined) return decided;
  return entry.source === "user" && entry.paused === true;
}

/** A schedule or folder trigger that can still fire (a spent `once` cannot). */
export function hasUnattendedTrigger(
  entry: Pick<AgentCatalogEntry, "triggers">,
  now: Date = new Date()
): boolean {
  return (entry.triggers ?? []).some(
    (t) =>
      t.kind === "folder" ||
      (t.kind === "schedule" &&
        (t.every !== "once" || nextOccurrence(t, now, hostTimeZone()) !== null))
  );
}

/**
 * Whether the agent needs the runtime to stay up: a trusted agent with a
 * trigger that can still fire — paused or not, since the user must be able to
 * resume it. The one predicate behind the status' `keepAlive` and the
 * workspace schedule.
 */
export function keepsRuntimeAlive(
  ctx: TrustHost,
  project: AgentProject,
  entry: AgentCatalogEntry,
  now: Date = new Date()
): boolean {
  const trust = agentTrustOf(ctx, project, entry);
  return (!trust || trust.state === "trusted") && hasUnattendedTrigger(entry, now);
}

/** Earliest next scheduled run of an agent (ISO), if any schedule trigger can fire. */
export function nextRunOf(
  entry: Pick<AgentCatalogEntry, "triggers">,
  now: Date = new Date()
): string | undefined {
  let best: Date | null = null;
  for (const trigger of entry.triggers ?? []) {
    if (trigger.kind !== "schedule") continue;
    const next = nextOccurrence(trigger, now, hostTimeZone());
    if (next && (!best || next < best)) best = next;
  }
  return best?.toISOString();
}

/** The mode the agent notifies in: the written one, else the default for its triggers. */
export function entryNotifyMode(entry: Pick<AgentCatalogEntry, "notify" | "triggers">): NotifyMode {
  return effectiveNotifyMode(entry.notify?.mode, hasUnattendedTrigger(entry));
}
