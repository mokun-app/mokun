// ── Agents status ───────────────────────────────────────────────────────────
// What clients show without asking: runs waiting on the user, unread results, the next
// scheduled runs and whether the runtime has to stay alive for triggers. The
// definition scan is cached by the hub (it reads every chat project's agent
// folder); the waiting list is rebuilt from the ledger and the live scopes.
import { agentConfigKey } from "./preflight.js";
import { agentsTray } from "./tray-summary.js";
import { withAgentsStatusText } from "./agent-wire-text.js";
import { alwaysAllowRule } from "./dry-run.js";
import { isUnreadRun } from "./run-policy.js";
import { toolNameLabel } from "./grant-label.js";
import type { AgentDiagnosticWire } from "./agents-wire.js";
import type { AppSettings } from "../../settings/app-settings.js";
import type {
  AgentNextRunWire,
  AgentStatusEntryWire,
  AgentsStatusWire,
  AgentTriggerDiagnosticWire
} from "./agent-run-wire.js";

import type { ConnectedTools, LiveChats } from "./run-host-views.js";
import {
  agentTitle,
  importedAgents,
  runProjectOf,
  scheduledAgents,
  type AgentProject
} from "./agent-catalog.js";
import {
  agentOwnPaused,
  entryNotifyMode,
  hasUnattendedTrigger,
  keepsRuntimeAlive,
  nextRunOf
} from "./agent-trigger-state.js";
import { agentTrustOf } from "./agent-consent.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";
import type { LedgerRun } from "./agent-run-ledger-doc.js";
import { pendingByAgent } from "./agent-status-pending.js";
import { latestDidNotRun, recentEnds, runsByAgent } from "./agent-status-runs.js";

/** @provenance cap Agents one status carries; it rides every state snapshot. */
const MAX_STATUS_AGENTS = 64;

/** The slow part of the status: derived from the definition files only. */
export interface TriggerView {
  keepAlive: boolean;
  nextRuns: AgentNextRunWire[];
  agents: AgentStatusEntryWire[];
  /** `<run project root>\n<agent>` → display title. */
  titles: Map<string, string>;
  /** Project id of each run scope root. */
  projectIds: Map<string, string>;
  /** Run scope root of each entry in `agents`, for what the ledger keeps per root. */
  roots: Map<AgentStatusEntryWire, string>;
}

/** `titleKey` → the latest preflight of the agent and the definition it checked. */
export type PreflightChecks = Map<string, { configKey: string; problems: AgentDiagnosticWire[] }>;

export function titleKey(root: string, agent: string): string {
  return `${root}\n${agent}`;
}

/** Imported definitions are listed for Run now and their trust card; they never fire here. */
function addImportedAgents(
  view: TriggerView,
  ctx: { configDir: string; workspaceRoot: string; isChatMode: boolean },
  checks: PreflightChecks
): void {
  for (const { project, entry } of importedAgents(ctx)) {
    const trust = agentTrustOf(ctx, project, entry);
    const check = checks.get(titleKey(project.root, entry.name));
    const problems = [
      ...(!trust || trust.state === "trusted"
        ? []
        : [{ code: "needs_trust" as const, subject: entry.name }]),
      ...(check?.configKey === agentConfigKey(entry) ? check.problems : [])
    ];
    view.titles.set(titleKey(project.root, entry.name), agentTitle(entry));
    view.agents.push({
      name: entry.name,
      title: agentTitle(entry),
      projectId: project.projectId,
      paused: false,
      notifyMode: entryNotifyMode(entry),
      ...(problems.length > 0 ? { diagnostics: problems } : {}),
      ...(trust ? { trust: trust.state } : {})
    });
  }
}

export function scanTriggers(
  ctx: { configDir: string; workspaceRoot: string; isChatMode: boolean; settings?: AppSettings },
  now: Date = new Date(),
  checks: PreflightChecks = new Map(),
  ledger?: Pick<AgentRunLedger, "pausedOf">
): TriggerView {
  const view: TriggerView = {
    keepAlive: false,
    nextRuns: [],
    agents: [],
    titles: new Map(),
    projectIds: new Map(),
    roots: new Map()
  };
  for (const { project, entry } of scheduledAgents(ctx)) {
    const home: AgentProject = runProjectOf(ctx, project, entry);
    view.titles.set(titleKey(home.root, entry.name), agentTitle(entry));
    view.projectIds.set(home.root, home.projectId);
    const paused = agentOwnPaused(ledger, home.root, entry);
    const trust = agentTrustOf(ctx, project, entry);
    const trusted = !trust || trust.state === "trusted";
    const nextRunAt =
      hasUnattendedTrigger(entry) && !paused && trusted ? nextRunOf(entry, now) : undefined;
    const check = checks.get(titleKey(home.root, entry.name));
    const problems = [
      ...(trusted ? [] : [{ code: "needs_trust" as const, subject: entry.name }]),
      ...(check?.configKey === agentConfigKey(entry) ? check.problems : [])
    ];
    const row: AgentStatusEntryWire = {
      name: entry.name,
      title: agentTitle(entry),
      projectId: home.projectId,
      ...(nextRunAt ? { nextRunAt } : {}),
      paused,
      notifyMode: entryNotifyMode(entry),
      ...(problems.length > 0 ? { diagnostics: problems } : {}),
      ...(trust ? { trust: trust.state } : {})
    };
    view.agents.push(row);
    view.roots.set(row, home.root);
    // The scheduler itself does not fire while paused; the runtime stays up so the user can resume.
    if (!keepsRuntimeAlive(ctx, project, entry, now)) continue;
    view.keepAlive = true;
    if (nextRunAt) {
      view.nextRuns.push({
        agent: entry.name,
        title: agentTitle(entry),
        projectId: home.projectId,
        nextRunAt
      });
    }
  }
  addImportedAgents(view, ctx, checks);
  view.nextRuns.sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt));
  view.agents.sort(
    (a, b) =>
      (a.nextRunAt ?? "\uffff").localeCompare(b.nextRunAt ?? "\uffff") ||
      a.title.localeCompare(b.title)
  );
  view.agents.splice(MAX_STATUS_AGENTS);
  return view;
}

/** The arguments of the call a run waits on: its message, else the shell command the ask carries. */
function pendingArguments(
  state: {
    messages: ReadonlyArray<{ toolCalls?: Array<{ id: string; function: { arguments: string } }> }>;
  },
  ask: { toolCallId: string; command?: string | undefined }
): string | undefined {
  for (const message of [...state.messages].reverse()) {
    const call = message.toolCalls?.find((c) => c.id === ask.toolCallId);
    if (call) return call.function.arguments;
  }
  return ask.command ? JSON.stringify({ command: ask.command }) : undefined;
}

/** A run that waits on the user, with the ask it waits on. */
function waitingEntry(
  ctx: { sessionHost: LiveChats; mcpStacks?: ConnectedTools },
  view: TriggerView,
  run: LedgerRun
) {
  const state = ctx.sessionHost.get(run.sessionId)?.store.getState();
  const ask = state?.pendingPermission;
  // Always allow offers the narrowest rule for this very call, never the whole tool.
  const args = state && ask ? pendingArguments(state, ask) : undefined;
  const toolOf = (name: string) =>
    ctx.mcpStacks
      ?.peek(ctx.mcpStacks.rootFor({ workspaceOverride: run.projectRoot }))
      ?.tools.find((tool) => tool.name === name);
  const rule =
    ask && ask.forced !== true && !ask.dryRun && !ask.safetyWarning && args !== undefined
      ? alwaysAllowRule(ask.toolName, args, {
          workspaceRoot: run.projectRoot,
          mcpServerIdOf: (name) => toolOf(name)?.serverId
        })
      : undefined;
  return {
    sessionId: run.sessionId,
    agent: run.agent,
    title: view.titles.get(titleKey(run.projectRoot, run.agent)) ?? run.agent,
    projectId: view.projectIds.get(run.projectRoot) ?? "",
    ...(ask
      ? {
          toolName: ask.toolName,
          toolLabel: toolNameLabel(ask.toolName, ask.command),
          reason: ask.reason,
          askId: ask.toolCallId,
          ...(ask.dryRun
            ? {
                dryRun: {
                  ...(ask.dryRun.hint ? { hint: ask.dryRun.hint } : {}),
                  ...(ask.dryRun.argsSummary ? { argsSummary: ask.dryRun.argsSummary } : {})
                }
              }
            : {})
        }
      : {}),
    ...(rule ? { rememberRule: rule } : {})
  };
}

export function composeAgentsStatus(
  ctx: {
    sessionHost: LiveChats;
    settings: AppSettings;
    workspaceRoot: string;
    isChatMode: boolean;
    mcpStacks?: ConnectedTools;
  },
  ledger: AgentRunLedger,
  view: TriggerView,
  diagnostics: readonly AgentTriggerDiagnosticWire[] = []
): AgentsStatusWire {
  const runs = ledger.all();
  const waiting = runs
    .filter((run) => run.status === "waiting")
    .map((run) => waitingEntry(ctx, view, run));
  // What is due changes with every attempt, the definition scan does not: joined here.
  const pending = pendingByAgent(ledger);
  const history = runsByAgent(runs);
  const agents = view.agents.map((agent) => {
    const key = `${view.roots.get(agent) ?? ""}\n${agent.name}`;
    const list = pending.get(key);
    const didNotRun = latestDidNotRun(history.get(key) ?? []);
    return {
      ...agent,
      ...(list && list.length > 0 ? { pending: list } : {}),
      ...(didNotRun ? { didNotRun } : {})
    };
  });
  const ends = recentEnds(runs, (run) => ({
    title: view.titles.get(titleKey(run.projectRoot, run.agent)) ?? run.agent,
    projectId: view.projectIds.get(run.projectRoot) ?? ""
  }));
  const needsTrust = view.agents.filter((a) => a.trust !== undefined && a.trust !== "trusted");
  const status = {
    waiting,
    unreadCount: runs.filter(isUnreadRun).length,
    paused: ctx.settings.agentsPaused === true,
    nextRuns: view.nextRuns,
    agents,
    keepAlive: view.keepAlive,
    ...(needsTrust.length > 0 ? { needsTrustCount: needsTrust.length } : {}),
    ...(ctx.isChatMode ? {} : { workspace: ctx.workspaceRoot }),
    ...(diagnostics.length > 0 ? { triggerDiagnostics: [...diagnostics] } : {}),
    ...(ends.length > 0 ? { recentEnds: ends } : {})
  };
  return { ...withAgentsStatusText(status, "en"), tray: agentsTray(status, "en") };
}
