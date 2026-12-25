// ── Agent automation ────────────────────────────────────────────────────────
// What the chat-mode GUI server runs for agent triggers: the scheduler, the
// folder triggers, the watch on the definition folders and run retention. The
// hub is the one owner of "the definitions changed"; everything here re-reads
// on its signal. A code runtime serves its own workspace's agents under its own
// lock. Never in a companion runtime or a headless run.
import { statSync } from "node:fs";
import path from "node:path";

import { hostTimeZone, onHostTimeZoneChange } from "./host-time-zone.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

import type { LaunchHost } from "./agent-run-launcher.js";

/** The launcher's host, and whether this process is a headless one-shot (which serves no triggers). */
type AutomationHost = LaunchHost & { headlessRun?: unknown };
import { pruneLedger } from "./agent-ledger-prune.js";
import { importedAgents, runProjectOf, scheduledAgents, servedProjects } from "./agent-catalog.js";
import { agentDefinitionDirs, AgentCatalogWatch } from "./agent-catalog-watch.js";
import { AgentFolderTriggers } from "./agent-folder-triggers.js";
import { isAgentPaused } from "./agent-pause.js";
import { agentRunHub } from "./agent-run-hub.js";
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

/** Starts the triggers once per runtime; returns the stop function. */
export function startAgentAutomation(ctx: AutomationHost): () => void {
  if (!eligible(ctx)) return () => {};
  const existing = running.get(ctx);
  if (existing) return existing;

  const hub = agentRunHub(ctx);
  let cache: ScheduledAgent[] | null = null;
  const agents = (): ScheduledAgent[] => (cache ??= scheduledAgents(ctx));
  const home = (agent: ScheduledAgent) => runProjectOf(ctx, agent.project, agent.entry);
  const paused = (agent: ScheduledAgent) =>
    isAgentPaused(ctx, hub.ledger, home(agent), agent.entry);
  const startRun = (request: Parameters<typeof startAgentRun>[1]) => startAgentRun(ctx, request);

  const servedRoots = (): string[] => [
    ...new Set([
      ...servedProjects(ctx).map((project) => project.root),
      ...agents().map((agent) => home(agent).root)
    ])
  ];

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
    onDiagnostics: (list) => hub.setTriggerDiagnostics(list)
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

  const knownPaths = new Map<string, string>();
  const candidatePaths = (root: string, agent: string) => [
    path.join(root, ".mokun", "agents", `${agent}.md`),
    path.join(ctx.configDir, "agents", `${agent}.md`)
  ];
  const offCatalog = hub.onCatalogChange(() => {
    cache = null;
    folders.sync();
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
  // A run ending frees a busy agent: what waits for it (slots, files) tries now.
  let liveRuns = hub.ledger.active().length;
  const offLedger = hub.ledger.onChange(() => {
    const live = hub.ledger.active().length;
    const ended = live < liveRuns;
    liveRuns = live;
    if (ended) {
      folders.serve({ force: true });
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
    void scheduler.retryDue();
  });
  // The user travelled: "08:00" means the new zone's 08:00 from now on.
  const offZone = onHostTimeZoneChange(() => {
    void scheduler.refresh();
    hub.rescanStatus();
  });

  catalogWatch.sync();
  folders.sync();
  scheduler.start();

  const stop = () => {
    offCatalog();
    offLedger();
    offActivity();
    offZone();
    catalogWatch.stop();
    folders.stop();
    scheduler.stop();
    running.delete(ctx);
  };
  running.set(ctx, stop);
  return stop;
}
