// ── Agent automation ────────────────────────────────────────────────────────
// What the chat-mode GUI server runs for agent triggers: the scheduler, the
// folder and pull request triggers, the watch on the definition folders and run retention. The
// hub is the one owner of "the definitions changed"; everything here re-reads
// on its signal. A code runtime serves its own workspace's agents under its own
// lock. Never in a companion runtime or a headless run.
import { statSync } from "node:fs";
import path from "node:path";

import { hostTimeZone, onHostTimeZoneChange } from "./host-time-zone.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

import type { LaunchHost } from "./agent-run-start.js";
import type { AgentTriggerDiagnosticWire } from "./agent-run-wire.js";
import { tellCheckStuck } from "./pull-request-stuck.js";

/** The launcher's host, and whether this process is a headless one-shot (which serves no triggers). */
type AutomationHost = LaunchHost & { headlessRun?: unknown };
import { pruneLedger } from "./agent-ledger-prune.js";
import { importedAgents, runProjectOf, scheduledAgents, servedProjects } from "./agent-catalog.js";
import { agentDefinitionDirs, AgentCatalogWatch } from "./agent-catalog-watch.js";
import { AgentFolderTriggers } from "./agent-folder-triggers.js";
import { AgentPullRequestTriggers } from "./agent-pull-request-triggers.js";
import { isAgentPaused } from "./agent-pause.js";
import { agentRunHub, type AgentRunHub } from "./agent-run-hub.js";
import { generatingChatCount } from "./agent-run-lane.js";
import { startAgentRun } from "./agent-run-launcher.js";
import { applyRunRetention } from "./agent-run-retention.js";
import { AgentScheduler, LOCK_STALE_MS, type ScheduledAgent } from "./agent-scheduler.js";
import { createSchedulerLock, schedulerLockPath } from "./agent-scheduler-lock.js";

function modifiedAt(file: string): number | undefined {
  try {
    return statSync(file).mtimeMs;
  } catch (error) {
    noteSuppressedError("agent-automation.mtime", error, "probe");
    return undefined;
  }
}

const running = new WeakMap<object, () => void>();

function eligible(ctx: AutomationHost): boolean {
  const hasHome = ctx.isChatMode || ctx.workspaceRoot.length > 0;
  return hasHome && ctx.headlessRun === undefined;
}

/** The agents whose triggers this runtime serves, re-read after `reset`. */
function triggerSources(ctx: AutomationHost, hub: AgentRunHub) {
  let cache: ScheduledAgent[] | null = null;
  const agents = (): ScheduledAgent[] => (cache ??= scheduledAgents(ctx));
  const home = (agent: ScheduledAgent) => runProjectOf(ctx, agent.project, agent.entry);
  const paused = (agent: ScheduledAgent) =>
    isAgentPaused(ctx, hub.ledger, home(agent), agent.entry);
  const startRun = (request: Parameters<typeof startAgentRun>[1]) => startAgentRun(ctx, request);
  const reset = () => {
    cache = null;
  };

  const servedRoots = (): string[] => [
    ...new Set([
      ...servedProjects(ctx).map((project) => project.root),
      ...agents().map((agent) => home(agent).root)
    ])
  ];
  return { agents, home, paused, startRun, servedRoots, reset };
}

type TriggerSources = ReturnType<typeof triggerSources>;

/** Each kind of trigger reports its own problems; clients read them as one list. */
function triggerDiagnosticsOf(hub: AgentRunHub) {
  const byKind = new Map<string, AgentTriggerDiagnosticWire[]>();
  return {
    set(kind: "folder" | "pull_request", list: AgentTriggerDiagnosticWire[]): void {
      byKind.set(kind, list);
      hub.setTriggerDiagnostics([...byKind.values()].flat());
    }
  };
}

/** The scheduler, the folder and pull request triggers, the watch on the definition folders and retention. */
function triggerServices(ctx: AutomationHost, hub: AgentRunHub, sources: TriggerSources) {
  const { agents, home, paused, startRun, servedRoots } = sources;
  const diagnostics = triggerDiagnosticsOf(hub);
  const scheduler = new AgentScheduler({
    agents,
    home,
    servedRoots,
    ledger: hub.ledger,
    paused,
    startRun,
    lock: createSchedulerLock(
      schedulerLockPath(
        ctx.configDir,
        ctx.isChatMode ? { mode: "chat" } : { mode: "code", workspaceRoot: ctx.workspaceRoot }
      ),
      { staleMs: LOCK_STALE_MS }
    ),
    timeZone: hostTimeZone,
    definitionModifiedAt: (agent) => modifiedAt(agent.entry.path),
    onHandled: () => hub.rescanStatus(),
    onTick: () => {
      // A new chat project brings its own agent folder: its agents are news.
      if (catalogWatch.sync()) hub.invalidateCatalog();
      folders.sync();
      // Files a busy or blocked start left behind are tried again once their wait ran out.
      folders.serve();
      pullRequests.sync();
      void hub.sweepOrphans();
      retain();
    }
  });
  const folders = new AgentFolderTriggers({
    agents,
    home,
    startRun,
    paused,
    ledger: hub.ledger,
    active: () => scheduler.isOwner,
    onDiagnostics: (list) => diagnostics.set("folder", list)
  });
  const pullRequests = new AgentPullRequestTriggers({
    agents,
    home,
    startRun,
    paused,
    ledger: hub.ledger,
    active: () => scheduler.isOwner,
    codeProjects: !ctx.isChatMode,
    tellStuck: (sessionId, number, checks) => tellCheckStuck(ctx, hub, sessionId, number, checks),
    releaseWorktrees: (sessionIds) => {
      for (const sessionId of sessionIds) void ctx.runSessions.releaseWorktree(sessionId);
    },
    onDiagnostics: (list) => diagnostics.set("pull_request", list)
  });
  const catalogWatch = new AgentCatalogWatch({
    dirs: () => agentDefinitionDirs(ctx),
    onChange: () => hub.invalidateCatalog()
  });
  const retain = () => {
    try {
      applyRunRetention(hub.ledger);
    } catch (error) {
      noteSuppressedError("agent-automation.retention", error, "best-effort");
    }
  };
  return { scheduler, folders, pullRequests, catalogWatch, retain };
}

type TriggerServices = ReturnType<typeof triggerServices>;

/** Re-reads and prunes after the definitions changed; returns the unsubscribe. */
function followCatalogChanges(
  ctx: AutomationHost,
  hub: AgentRunHub,
  sources: TriggerSources,
  services: TriggerServices
): () => void {
  const { agents, home } = sources;
  const { scheduler, folders, pullRequests } = services;
  const knownPaths = new Map<string, string>();
  const candidatePaths = (root: string, agent: string) => [
    path.join(root, ".mokun", "agents", `${agent}.md`),
    path.join(ctx.configDir, "agents", `${agent}.md`)
  ];
  return hub.onCatalogChange(() => {
    sources.reset();
    folders.sync();
    pullRequests.sync();
    void scheduler.refresh();
    try {
      // Imported agents never fire here, but their runs and grant bookkeeping are theirs to keep.
      pruneLedger(
        hub.ledger,
        [...agents(), ...importedAgents(ctx)],
        home,
        servedProjects(ctx).map((project) => project.root),
        { knownPaths, candidatePaths }
      );
    } catch (error) {
      noteSuppressedError("agent-automation.prune", error, "best-effort");
    }
  });
}

/** Retries what waits once a run or a chat's answer ends; returns the unsubscribes. */
function followRunsAndChats(ctx: AutomationHost, hub: AgentRunHub, services: TriggerServices) {
  const { scheduler, folders, pullRequests, retain } = services;
  // A run ending frees a busy agent: what waits for it (slots, files) tries now.
  let liveRuns = hub.ledger.active().length;
  const offLedger = hub.ledger.onChange(() => {
    const live = hub.ledger.active().length;
    const ended = live < liveRuns;
    liveRuns = live;
    if (ended) {
      folders.serve({ force: true });
      pullRequests.serve();
      void scheduler.retryDue();
    }
    retain();
  });
  // A start that waited for a chat on its model endpoint tries again once a chat stops generating.
  let generating = generatingChatCount(ctx, hub.ledger);
  const offActivity = ctx.sessionHost.onActivityChange(() => {
    const now = generatingChatCount(ctx, hub.ledger);
    const stopped = now < generating;
    generating = now;
    if (!stopped) return;
    folders.serve({ force: true });
    pullRequests.serve();
    void scheduler.retryDue();
  });
  return { offLedger, offActivity };
}

/** Starts the triggers once per runtime; returns the stop function. */
export function startAgentAutomation(ctx: AutomationHost): () => void {
  if (!eligible(ctx)) return () => {};
  const existing = running.get(ctx);
  if (existing) return existing;

  const hub = agentRunHub(ctx);
  const sources = triggerSources(ctx, hub);
  const services = triggerServices(ctx, hub, sources);
  const { scheduler, folders, pullRequests, catalogWatch } = services;
  const offCatalog = followCatalogChanges(ctx, hub, sources, services);
  const { offLedger, offActivity } = followRunsAndChats(ctx, hub, services);
  // The user travelled: "08:00" means the new zone's 08:00 from now on.
  const offZone = onHostTimeZoneChange(() => {
    void scheduler.refresh();
    hub.rescanStatus();
  });

  catalogWatch.sync();
  folders.sync();
  scheduler.start();
  pullRequests.sync();

  const stop = () => {
    offCatalog();
    offLedger();
    offActivity();
    offZone();
    catalogWatch.stop();
    folders.stop();
    pullRequests.stop();
    scheduler.stop();
    running.delete(ctx);
  };
  running.set(ctx, stop);
  return stop;
}
