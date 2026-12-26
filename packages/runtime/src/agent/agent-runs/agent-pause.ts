// ── Agent pause ─────────────────────────────────────────────────────────────
// Two switches stop schedule and folder starts: the user's pause of the agent
// (kept in the ledger, keyed by canonical root, source and name — a repository
// file cannot pause or un-pause itself) and the app's `agentsPaused` setting.
// `@`, Run now and test runs ignore both.
// Resuming never catches up: before triggers come back on, every schedule
// cursor moves to now, so the slots that passed while paused stay skipped.
import { scheduleTriggerKey } from "../sub-agent/schedule.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import type { AppSettings } from "../../settings/app-settings.js";
import type { RunHubHost } from "./agent-run-hub.js";

import { runProjectOf, scheduledAgents } from "./agent-catalog.js";
import { agentOwnPaused } from "./agent-trigger-state.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";
import { agentRunHub } from "./agent-run-hub.js";

export function agentsPaused(ctx: { settings: AppSettings }): boolean {
  return ctx.settings.agentsPaused === true;
}

export function isAgentPaused(
  ctx: { settings: AppSettings },
  ledger: Pick<AgentRunLedger, "pausedOf">,
  home: { root: string },
  entry: Pick<AgentCatalogEntry, "source" | "name" | "paused">
): boolean {
  return agentsPaused(ctx) || agentOwnPaused(ledger, home.root, entry);
}

/** Move the schedule cursors of the matching agents (all when no name) to now. */
export function advanceScheduleCursors(
  ctx: RunHubHost,
  only?: { name: string; root: string },
  now: Date = new Date()
): void {
  const { ledger } = agentRunHub(ctx);
  for (const { project, entry } of scheduledAgents(ctx)) {
    const home = runProjectOf(ctx, project, entry);
    if (only && (entry.name !== only.name || home.root !== only.root)) continue;
    for (const trigger of entry.triggers ?? []) {
      if (trigger.kind !== "schedule") continue;
      ledger.setLastScheduledAt(
        home.root,
        entry.name,
        scheduleTriggerKey(trigger),
        now.toISOString()
      );
    }
  }
}

/** The global switch moved: resuming skips what passed, and clients get the new status. */
export function applyAgentsPauseChange(ctx: RunHubHost, previous: boolean, next: boolean): void {
  if (previous === next) return;
  if (previous && !next) advanceScheduleCursors(ctx);
  agentRunHub(ctx).rescanStatus();
}
