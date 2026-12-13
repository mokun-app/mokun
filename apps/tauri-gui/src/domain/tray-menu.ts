/**
 * The tray menu as data: the runtime's `agentsStatus.tray` (who waits, which
 * agents, their next run in the runtime's words) mapped to the payload the
 * native shell draws (`src-tauri/src/tray`) and the table that turns a clicked
 * id back into an action. The shell holds no policy; the fixed labels come
 * through `text`, and which agents run or wait is the runtime's.
 */

import { didNotRunText, runWhenText } from "./agent-inbox.js";
import type { AgentTrayAgentView } from "./agent-tray.js";
import {
  didNotRunOf,
  pendingOf,
  type AgentDidNotRunView,
  type AgentsStatusView
} from "./agents.js";

export type TrayMenuItem =
  | { kind: "item"; id: string; text: string }
  | { kind: "header"; text: string }
  | { kind: "separator" }
  | { kind: "submenu"; text: string; children: TrayMenuItem[] };

export interface TrayPayload {
  /** `agentsStatus.keepAlive`: an unattended agent exists. */
  keepAlive: boolean;
  /** A run waits for the user: draw the dot, keep the app alive. */
  attention: boolean;
  /** Every agent is paused: the tray stays so "Resume" is reachable (the shell ORs it into keep-alive). */
  paused: boolean;
  tooltip: string;
  openLabel: string;
  quitLabel: string;
  items: TrayMenuItem[];
  backgroundReason: string;
  fallbackNotice: { title: string; body: string };
}

export type TrayAction =
  /** `background`: the run waits in the background chat-space runtime; opening its chat would end it. */
  | { kind: "openRun"; sessionId: string; projectId: string | null; background: boolean }
  /** `background`: the row came from the background chat-space runtime, which runs it. */
  | { kind: "runAgent"; name: string; projectId: string | null; background: boolean }
  /** Pause (true) or resume (false) every agent trigger; `background`: the background runtime too. */
  | { kind: "setPaused"; paused: boolean; background: boolean }
  /** Open the agent's editor on its readiness check (an occurrence did not run). */
  | { kind: "openAgentCheck"; name: string; projectId: string | null };

/** Localized copy; each entry reads one catalog string. */
export interface TrayText {
  tooltip: () => string;
  tooltipWaiting: (count: number) => string;
  open: () => string;
  quit: () => string;
  waitingHeader: () => string;
  waitingItem: (title: string) => string;
  /** A waiting run with the runtime's label of what it asks for. */
  waitingRow: (title: string, label: string) => string;
  agentsHeader: () => string;
  agentRow: (title: string, when: string) => string;
  runNow: () => string;
  pauseAll: () => string;
  resumeAll: () => string;
  /** An agent row without a next run because it (or every agent) is paused. */
  agentPaused: (title: string) => string;
  /** An agent whose file changed since it was trusted: it does not start until reviewed. */
  agentNeedsTrust: (title: string) => string;
  /** An agent whose trigger fired and waits to start, since `time`. */
  agentPending: (title: string, time: string) => string;
  /** An agent whose latest occurrence did not run: `line` is "Did not run at 08:00 — reason". */
  agentDidNotRun: (title: string, line: string) => string;
  /** The menu entry that opens the agent's readiness check. */
  agentCheck: () => string;
  backgroundReason: () => string;
  noticeTitle: () => string;
  noticeBody: () => string;
}

export interface TrayModel {
  payload: TrayPayload;
  /** Clicked menu id → what the webview does. */
  actions: ReadonlyMap<string, TrayAction>;
}

/** Listed per section; the native menu is bounded further (`payload.rs`). @provenance design */
const MAX_PER_SECTION = 10;

const PAUSE_ID = "agents-pause";

const agentCheckId = (projectId: string, name: string): string =>
  `agent-check:${encodeURIComponent(projectId)}:${encodeURIComponent(name)}`;

/**
 * Ids name what they act on (the run's session, the agent's project and handle),
 * never a position: a click on a menu the status has since reordered still
 * reaches the same run or agent, or nothing.
 */
export const runOpenId = (sessionId: string): string => `run-open:${encodeURIComponent(sessionId)}`;
export const agentRunId = (projectId: string, name: string): string =>
  `agent-run:${encodeURIComponent(projectId)}:${encodeURIComponent(name)}`;

/** What the row says besides its title: a due occurrence that has not started wins over one that did not run. */
interface RowFacts {
  dueSince: string | undefined;
  didNotRun: AgentDidNotRunView | undefined;
}

function agentRowText(
  entry: AgentTrayAgentView,
  pausedAll: boolean,
  facts: RowFacts,
  text: TrayText
): string {
  if (entry.needsTrust) return text.agentNeedsTrust(entry.title);
  if (pausedAll || entry.paused) return text.agentPaused(entry.title);
  if (facts.dueSince !== undefined) {
    return text.agentPending(entry.title, runWhenText(Date.parse(facts.dueSince)));
  }
  if (facts.didNotRun) return text.agentDidNotRun(entry.title, didNotRunText(facts.didNotRun));
  return entry.nextRunText ? text.agentRow(entry.title, entry.nextRunText) : entry.title;
}

export function buildTrayModel(status: AgentsStatusView, text: TrayText): TrayModel {
  const actions = new Map<string, TrayAction>();
  const items: TrayMenuItem[] = [];
  const { tray } = status;

  const waiting = tray.waiting.slice(0, MAX_PER_SECTION);
  if (waiting.length > 0) {
    items.push({ kind: "header", text: text.waitingHeader() });
    waiting.forEach((entry) => {
      const id = runOpenId(entry.sessionId);
      actions.set(id, {
        kind: "openRun",
        sessionId: entry.sessionId,
        projectId: entry.projectId || null,
        background: entry.background === true
      });
      items.push({
        kind: "item",
        id,
        text: !entry.label
          ? text.waitingItem(entry.title)
          : entry.title
            ? text.waitingRow(entry.title, entry.label)
            : entry.label
      });
    });
  }

  const upcoming = tray.agents.slice(0, MAX_PER_SECTION);
  if (upcoming.length > 0) {
    if (items.length > 0) items.push({ kind: "separator" });
    items.push({ kind: "header", text: text.agentsHeader() });
    upcoming.forEach((entry) => {
      const id = agentRunId(entry.projectId, entry.name);
      actions.set(id, {
        kind: "runAgent",
        name: entry.name,
        projectId: entry.projectId || null,
        background: entry.background === true
      });
      const facts: RowFacts = {
        dueSince: pendingOf(status, entry)[0]?.dueSince,
        didNotRun: didNotRunOf(status, entry)
      };
      const children: TrayMenuItem[] = [{ kind: "item", id, text: text.runNow() }];
      // The check lives in the editor of the runtime in front; a background row has no editor here.
      if (facts.didNotRun && facts.dueSince === undefined && entry.background !== true) {
        const checkId = agentCheckId(entry.projectId, entry.name);
        actions.set(checkId, {
          kind: "openAgentCheck",
          name: entry.name,
          projectId: entry.projectId || null
        });
        children.push({ kind: "item", id: checkId, text: text.agentCheck() });
      }
      items.push({
        kind: "submenu",
        text: agentRowText(entry, tray.pausedAll, facts, text),
        children
      });
    });
  }

  if (upcoming.length > 0 || tray.pausedAll) {
    if (items.length > 0) items.push({ kind: "separator" });
    actions.set(PAUSE_ID, {
      kind: "setPaused",
      paused: !tray.pausedAll,
      background: tray.backgroundAgents === true
    });
    items.push({
      kind: "item",
      id: PAUSE_ID,
      text: tray.pausedAll ? text.resumeAll() : text.pauseAll()
    });
  }

  return {
    payload: {
      keepAlive: status.keepAlive,
      attention: tray.waiting.length > 0,
      paused: tray.pausedAll,
      tooltip: tray.waiting.length > 0 ? text.tooltipWaiting(tray.waiting.length) : text.tooltip(),
      openLabel: text.open(),
      quitLabel: text.quit(),
      items,
      backgroundReason: text.backgroundReason(),
      fallbackNotice: { title: text.noticeTitle(), body: text.noticeBody() }
    },
    actions
  };
}

/** Stable key of a payload: equal keys mean the shell needs no update. */
export function trayPayloadKey(payload: TrayPayload): string {
  return JSON.stringify(payload);
}

/**
 * First wait before the tray update is sent again after a failure.
 * @provenance design A failed invoke is a shell hiccup (window starting, bridge busy); a second is enough for most.
 */
const RETRY_BASE_MS = 1000;
/**
 * Longest wait between tray update retries.
 * @provenance design Keep-alive correctness matters more than quiet logs; half a minute bounds the stale menu.
 */
const RETRY_MAX_MS = 30_000;

/** Wait before the next attempt after `failures` failed updates in a row (doubling, capped). */
export function trayRetryDelay(failures: number): number {
  return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, failures - 1));
}
