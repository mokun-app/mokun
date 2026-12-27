// ── Agent summary ───────────────────────────────────────────────────────────
// One catalog entry as it crosses the wire, with what the ledger knows of it.
import type { AgentRunLedger } from "./agent-run-ledger.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import { scheduleTriggerKey, nextOccurrence } from "../sub-agent/schedule.js";
import { hostTimeZone } from "./host-time-zone.js";
import type { AgentGrantSuggestionWire, AgentPendingWire } from "./agent-run-wire.js";
import { grantSuggestions } from "./grant-suggestions.js";
import {
  type TrustHost,
  type CatalogHost,
  type AgentProject,
  runProjectOf,
  agentTitle,
  agentHomeOf
} from "./agent-catalog.js";
import type { AgentDiagnosticWire, AgentSummaryWire } from "./agents-wire.js";
import { isRealRun, latestDidNotRun } from "./agent-status-runs.js";
import { agentTrustOf, agentTrustDigestOf } from "./agent-consent.js";
import { nextRunOf, entryNotifyMode, agentOwnPaused } from "./agent-trigger-state.js";
import { withTriggerSummary } from "./trigger-summary.js";
import { grantLabels } from "./grant-label.js";
import { scriptCoveredByGrants } from "./script-grant.js";
import { agentRowStatus } from "./agent-row-status.js";
import type { AppSettings } from "../../settings/app-settings.js";

/** Indices of `once` triggers whose slot has been handled. */
function doneTriggers(
  ledger: AgentRunLedger,
  root: string,
  entry: AgentCatalogEntry
): { doneTriggers?: number[] } {
  const done: number[] = [];
  (entry.triggers ?? []).forEach((trigger, index) => {
    if (trigger.kind !== "schedule" || trigger.every !== "once") return;
    const last = ledger.lastScheduledAt(root, entry.name, scheduleTriggerKey(trigger));
    const slot = nextOccurrence(trigger, new Date(0), hostTimeZone());
    if (last && slot && Date.parse(last) >= slot.getTime()) done.push(index);
  });
  return done.length > 0 ? { doneTriggers: done } : {};
}

function suggestionsOf(
  ledger: AgentRunLedger,
  root: string,
  entry: AgentCatalogEntry
): { grantSuggestions?: AgentGrantSuggestionWire[] } {
  const found = grantSuggestions(ledger.allowedReadsOf(root, entry.name), entry.grants ?? []);
  return found.length > 0 ? { grantSuggestions: found } : {};
}

function grantUse(
  ledger: AgentRunLedger,
  root: string,
  entry: AgentCatalogEntry
): { grantLastUsedAt?: Record<string, number> } {
  const used = ledger.grantLastUsedAt(root, entry.name, entry.grants ?? []);
  return Object.keys(used).length > 0 ? { grantLastUsedAt: used } : {};
}

export function summarizeAgent(
  ctx: TrustHost &
    Pick<CatalogHost, "isChatMode"> & { settings?: Pick<AppSettings, "agentsPaused"> },
  project: AgentProject,
  entry: AgentCatalogEntry,
  ledger: AgentRunLedger,
  now: Date = new Date(),
  diagnostics: AgentDiagnosticWire[] | undefined = undefined,
  locale?: string,
  pending?: readonly AgentPendingWire[]
): AgentSummaryWire {
  const home = runProjectOf(ctx, project, entry);
  const runs = ledger.runsOf(home.root, entry.name);
  const last = runs.find(isRealRun);
  const didNotRun = latestDidNotRun(runs);
  const trust = agentTrustOf(ctx, project, entry);
  const shown: AgentDiagnosticWire[] = [
    ...(trust && trust.state !== "trusted"
      ? [{ code: "needs_trust" as const, subject: entry.name }]
      : []),
    ...(diagnostics ?? [])
  ];
  const nextRunAt = trust && trust.state !== "trusted" ? undefined : nextRunOf(entry, now);
  const waiting = runs.some((run) => run.status === "waiting");
  const paused = agentOwnPaused(ledger, home.root, entry);
  const status = agentRowStatus({
    waiting,
    trust: trust?.state,
    paused: paused || ctx.settings?.agentsPaused === true,
    problemCount: shown.length,
    lastRunStatus: last?.status
  });
  return {
    name: entry.name,
    title: agentTitle(entry),
    projectId: runProjectOf(ctx, project, entry).projectId,
    description: entry.description,
    prompt: entry.prompt,
    source: entry.source,
    readOnly: entry.readOnly,
    path: entry.path,
    ...(entry.tools ? { tools: entry.tools } : {}),
    ...agentHomeOf(ctx, project, entry),
    ...(entry.model ? { model: entry.model } : {}),
    ...(entry.thinking ? { thinking: entry.thinking } : {}),
    triggers: (entry.triggers ?? []).map((trigger) => withTriggerSummary(trigger, locale)),
    grants: entry.grants ?? [],
    grantLabels: grantLabels(entry.grants ?? []),
    ...grantUse(ledger, runProjectOf(ctx, project, entry).root, entry),
    ...suggestionsOf(ledger, runProjectOf(ctx, project, entry).root, entry),
    ...(entry.notify ? { notify: entry.notify } : {}),
    notifyMode: entryNotifyMode(entry),
    paused,
    ...(nextRunAt ? { nextRunAt } : {}),
    ...(last
      ? { lastRun: { sessionId: last.sessionId, status: last.status, startedAt: last.startedAt } }
      : {}),
    waiting,
    status,
    ...(didNotRun ? { didNotRun } : {}),
    ...(pending && pending.length > 0 ? { pending: [...pending] } : {}),
    ...doneTriggers(ledger, runProjectOf(ctx, project, entry).root, entry),
    session: entry.session ?? "new",
    deliver: entry.deliver ?? [],
    skills: entry.skills ?? [],
    mode: entry.mode ?? "agent",
    ...(entry.script ? { script: entry.script } : {}),
    ...(entry.workflow ? { workflow: entry.workflow } : {}),
    ...(entry.mode === "script" && entry.script
      ? { scriptGranted: scriptCoveredByGrants(entry.script, entry.grants ?? [], home.root) }
      : {}),
    ...(shown.length > 0 ? { diagnostics: shown } : {}),
    ...(trust ? { trust: trust.state } : {}),
    // Always: a link's consent card for a definition without powers still echoes the digest it saw.
    trustDigest: trust?.digest ?? agentTrustDigestOf(ctx, project, entry)
  };
}
