// ── Agent run hub ───────────────────────────────────────────────────────────
// One per runtime: the ledger, its follow of the session host's activity, and
// the cached `agentsStatus` clients receive by push. The status is recomputed
// on a ledger or activity change and when a definition is saved or deleted,
// never per state snapshot.
import { finalAnswerOf } from "../sub-agent/quiet-run.js";
import { isTerminalStatus } from "./run-policy.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { sessionActivityOf } from "../session/session-activity.js";
import { sessionStoredExists } from "../../sessions/session-store.js";
import type { AgentDiagnosticWire } from "./agents-wire.js";
import type { AgentsStatusWire, AgentTriggerDiagnosticWire } from "./agent-run-wire.js";

import { bootedAt, processIsAlive, processStartedAt } from "../../platform/process-liveness.js";
import { hostChangeSignal } from "../../utils/host-change-signal.js";
import type { AppSettings } from "../../settings/app-settings.js";
import type { ConnectedTools, LiveRunChats } from "./run-host-views.js";
import type { GrantsHost } from "./agent-run-grants.js";
import { clearRunPowers } from "./agent-run-grants.js";
import { AgentRunLedger } from "./agent-run-ledger.js";
import {
  composeAgentsStatus,
  scanTriggers,
  titleKey,
  type PreflightChecks,
  type TriggerView
} from "./agent-status.js";

export interface AgentRunHub {
  readonly ledger: AgentRunLedger;
  status(): AgentsStatusWire;
  /** Settle runs whose process died or whose chat is gone (startup and every scheduler tick). */
  sweepOrphans(): Promise<void>;
  /** Display title and chat project id of the agent a ledger run belongs to. */
  describeRun(projectRoot: string, agent: string): { title: string; projectId: string };
  /** A definition file changed: rescan triggers, publish the status, tell the listeners. */
  invalidateCatalog(): void;
  /** Rescan triggers and publish the status only (next runs moved on). */
  rescanStatus(): void;
  /** Called after every `invalidateCatalog` — the scheduler and folder triggers re-read. */
  onCatalogChange(listener: () => void): () => void;
  /** Folder triggers that cannot work right now; replaces the previous list. */
  setTriggerDiagnostics(list: AgentTriggerDiagnosticWire[]): void;
  /** The result of the latest preflight of an agent under a definition fingerprint. */
  noteCheck(
    projectRoot: string,
    agent: string,
    configKey: string,
    problems: AgentDiagnosticWire[]
  ): void;
  /** What the latest preflight found, while the definition is still the one it checked. */
  diagnosticsOf(projectRoot: string, agent: string, configKey: string): AgentDiagnosticWire[];
}

/** Two values that would go over the wire as the same JSON. */
function sameWire(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * `ps` children running at once during a sweep.
 * @provenance cap
 */
const PS_CONCURRENCY = 8;

/** What the hub reads of its host: the open chats, the settings and where agents are defined. */
export interface RunHubHost extends GrantsHost {
  sessionHost: LiveRunChats;
  settings: AppSettings;
  mcpStacks?: ConnectedTools;
}

const hubs = new WeakMap<object, AgentRunHub>();

/** The hub if this runtime already runs agents; the sweep settles whatever it missed. */
export function existingAgentRunHub(ctx: RunHubHost): AgentRunHub | undefined {
  return hubs.get(ctx);
}

/** Settles the ledger runs no live process or chat carries any more. */
async function settleLedgerOrphans(ctx: RunHubHost, ledger: AgentRunLedger): Promise<void> {
  // `ps` is asked first, asynchronously, for the other processes' runs; the settle itself is synchronous.
  const pids = [...new Set(ledger.active().flatMap((run) => (run.pid ? [run.pid] : [])))].filter(
    (pid) => processIsAlive(pid)
  );
  const starts = new Map<number, number | undefined>();
  for (let i = 0; i < pids.length; i += PS_CONCURRENCY) {
    await Promise.all(
      pids.slice(i, i + PS_CONCURRENCY).map(async (pid) => {
        starts.set(pid, await processStartedAt(pid));
      })
    );
  }
  ledger.settleOrphans({
    isAlive: processIsAlive,
    startedAtOf: (pid) => starts.get(pid),
    ownPid: process.pid,
    bootedAt: bootedAt(),
    chatExists: (id) => ctx.sessionHost.get(id) !== undefined || sessionStoredExists(id)
  });
}

/** Moves every live ledger run on with what its open chat shows. */
function applyLiveActivity(ctx: RunHubHost, ledger: AgentRunLedger): void {
  for (const run of ledger.active()) {
    const scope = ctx.sessionHost.get(run.sessionId);
    if (!scope) {
      // A queued run whose chat is no longer open here lost its queue (an item that had started would hold its process).
      if (run.queuedItemId) ledger.settleReleasedQueue(run.sessionId);
      continue;
    }
    const state = scope.store.getState();
    ledger.applyActivity(
      run.sessionId,
      sessionActivityOf(state),
      Date.now(),
      () => finalAnswerOf(state.messages),
      run.queuedItemId ? scope.controller.flushItems.phase(run.queuedItemId) : undefined
    );
    // A run that just settled keeps no power: its chat asks like any other from here on.
    const settled = ledger.get(run.sessionId);
    if (settled && isTerminalStatus(settled.status)) clearRunPowers(ctx, run.sessionId);
  }
}

/** Keeps the latest preflight of an agent; true when it differs from what was kept. */
function recordCheck(
  checks: PreflightChecks,
  projectRoot: string,
  agent: string,
  configKey: string,
  problems: AgentDiagnosticWire[]
): boolean {
  const key = titleKey(projectRoot, agent);
  const before = checks.get(key);
  if (before?.configKey === configKey && sameWire(before.problems, problems)) return false;
  checks.set(key, { configKey, problems });
  return true;
}

function checkedProblems(
  checks: PreflightChecks,
  projectRoot: string,
  agent: string,
  configKey: string
): AgentDiagnosticWire[] {
  const found = checks.get(titleKey(projectRoot, agent));
  return found?.configKey === configKey ? found.problems : [];
}

export function agentRunHub(ctx: RunHubHost): AgentRunHub {
  const existing = hubs.get(ctx);
  if (existing) return existing;
  const ledger = new AgentRunLedger(ctx.configDir);
  // Callers fire and forget: a failed sweep is noted, never an unhandled rejection.
  const sweepOrphans = (): Promise<void> =>
    settleLedgerOrphans(ctx, ledger).catch((error: unknown) =>
      noteSuppressedError("agent-run-hub.sweepOrphans", error, "best-effort")
    );
  void sweepOrphans();
  // The permission engine tells which session grant allowed a call; a run chat is a ledger run.
  ctx.permissionPolicy.setSessionGrantObserver((sessionId, rule) =>
    ledger.noteGrantUsed(sessionId, rule)
  );
  let view: TriggerView | null = null;
  let cached: AgentsStatusWire | null = null;
  let diagnostics: AgentTriggerDiagnosticWire[] = [];
  const catalogListeners = new Set<() => void>();
  const checks: PreflightChecks = new Map();

  const compute = (): AgentsStatusWire => {
    view ??= scanTriggers(ctx, new Date(), checks, ledger);
    return composeAgentsStatus(ctx, ledger, view, diagnostics);
  };
  const publish = () => {
    const before = cached;
    cached = compute();
    if (before && sameWire(before, cached)) return;
    // Clients get the status as a state patch: the workbench signal is that wire.
    hostChangeSignal(ctx).notify();
  };

  const followActivity = () => {
    applyLiveActivity(ctx, ledger);
    publish();
  };
  ctx.sessionHost.onActivityChange(followActivity);
  ledger.onChange(publish);

  const hub: AgentRunHub = {
    ledger,
    status: () => (cached ??= compute()),
    sweepOrphans,
    describeRun: (projectRoot, agent) => {
      view ??= scanTriggers(ctx, new Date(), checks, ledger);
      return {
        title: view.titles.get(titleKey(projectRoot, agent)) ?? agent,
        projectId: view.projectIds.get(projectRoot) ?? ""
      };
    },
    rescanStatus: () => {
      view = null;
      publish();
    },
    invalidateCatalog: () => {
      hub.rescanStatus();
      for (const listener of catalogListeners) listener();
    },
    onCatalogChange: (listener) => {
      catalogListeners.add(listener);
      return () => catalogListeners.delete(listener);
    },
    noteCheck: (projectRoot, agent, configKey, problems) => {
      if (recordCheck(checks, projectRoot, agent, configKey, problems)) hub.rescanStatus();
    },
    diagnosticsOf: (projectRoot, agent, configKey) =>
      checkedProblems(checks, projectRoot, agent, configKey),
    setTriggerDiagnostics: (list) => {
      if (sameWire(list, diagnostics)) return;
      diagnostics = list;
      publish();
    }
  };
  hubs.set(ctx, hub);
  return hub;
}
