/**
 * The tray part of the runtime's `agentsStatus` (`tray`): who waits, which
 * agents, their next run in the runtime's words. Decoded tolerantly; the
 * native menu is drawn from it by `tray-menu.ts`.
 */

import { isRecord } from "./is-record.js";

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

/** A run waiting for the user, as the runtime words it for the tray menu. */
export interface AgentTrayWaitingView {
  sessionId: string;
  projectId: string;
  title: string;
  /** The menu line in the UI language; empty when the runtime sent none. */
  label: string;
  /** Read from the background chat-space runtime, not the one in front: actions go there. */
  background?: boolean;
}

/** An agent row of the tray menu; `nextRunText` is the runtime's own wording. */
export interface AgentTrayAgentView {
  name: string;
  title: string;
  projectId: string;
  paused: boolean;
  nextRunText?: string;
  /** The file changed since it was last trusted: it will not start unattended until reviewed. */
  needsTrust?: boolean;
  /** Read from the background chat-space runtime, not the one in front: actions go there. */
  background?: boolean;
}

/** What the tray menu lists (`agentsStatus.tray`): the runtime decides, the shell draws. */
export interface AgentTrayView {
  waiting: AgentTrayWaitingView[];
  agents: AgentTrayAgentView[];
  pausedAll: boolean;
  /** The background runtime holds agents too: pausing or resuming reaches it as well. */
  backgroundAgents?: boolean;
}

export const EMPTY_AGENT_TRAY: AgentTrayView = { waiting: [], agents: [], pausedAll: false };

const inBackground = <T extends { background?: boolean }>(entry: T): T => ({
  ...entry,
  background: true
});

/**
 * Two trays as one menu (the runtime in front and the background chat-space runtime's); the first
 * wins a duplicate. Rows of the second say so, so a click reaches the runtime that owns them.
 * "All paused" holds when every runtime that has agents (or a pause of its own) is paused.
 */
export function mergeAgentTrays(first: AgentTrayView, second: AgentTrayView): AgentTrayView {
  const sessions = new Set(first.waiting.map((entry) => entry.sessionId));
  const agents = new Set(first.agents.map((entry) => `${entry.projectId}\u0000${entry.name}`));
  const involved = [first, second].filter((tray) => tray.agents.length > 0 || tray.pausedAll);
  return {
    waiting: [
      ...first.waiting,
      ...second.waiting.filter((entry) => !sessions.has(entry.sessionId)).map(inBackground)
    ],
    agents: [
      ...first.agents,
      ...second.agents
        .filter((entry) => !agents.has(`${entry.projectId}\u0000${entry.name}`))
        .map(inBackground)
    ],
    pausedAll: involved.length > 0 && involved.every((tray) => tray.pausedAll),
    ...(second.agents.length > 0 || second.pausedAll ? { backgroundAgents: true } : {})
  };
}

/** An `agentsStatus.tray` (or the whole status' `tray`); empty for anything else. */
export function readAgentTray(value: unknown): AgentTrayView {
  if (!isRecord(value)) return EMPTY_AGENT_TRAY;
  const list = (entry: unknown): unknown[] => (Array.isArray(entry) ? entry : []);
  return {
    waiting: list(value.waiting).flatMap((entry): AgentTrayWaitingView[] =>
      isRecord(entry) && str(entry.sessionId)
        ? [
            {
              sessionId: entry.sessionId as string,
              projectId: typeof entry.projectId === "string" ? entry.projectId : "",
              title: str(entry.title) ?? "",
              label: str(entry.label) ?? ""
            }
          ]
        : []
    ),
    agents: list(value.agents).flatMap((entry): AgentTrayAgentView[] => {
      if (!isRecord(entry) || !str(entry.name)) return [];
      const name = entry.name as string;
      const nextRunText = str(entry.nextRunText);
      return [
        {
          name,
          title: str(entry.title) ?? name,
          projectId: typeof entry.projectId === "string" ? entry.projectId : "",
          paused: entry.paused === true,
          ...(entry.needsTrust === true ? { needsTrust: true } : {}),
          ...(nextRunText ? { nextRunText } : {})
        }
      ];
    }),
    pausedAll: value.pausedAll === true
  };
}
