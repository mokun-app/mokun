// ── Ledger pruning ──────────────────────────────────────────────────────────
// The ledger keeps cursors, seen files and chats per agent and trigger. When a
// definition goes away or loses a trigger its bookkeeping goes too; otherwise
// the file grows with every agent ever written.
import { existsSync } from "node:fs";

import { scheduleTriggerKey } from "../sub-agent/schedule.js";

import { folderTriggerKey } from "./agent-folder-triggers.js";
import { pullRequestTriggerKey } from "./agent-pull-request-triggers.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";
import type { ScheduledAgent } from "./agent-scheduler.js";

/**
 * Drops the bookkeeping of agents and triggers that are no longer defined, for
 * the roots this runtime serves. Nothing is pruned from an empty catalog: an
 * unreadable agent folder must not erase the cursors of every agent. An agent
 * that merely stopped parsing (a half-saved edit) keeps its bookkeeping while
 * its definition file still exists: `knownPaths` remembers where each agent
 * was seen, `candidatePaths` names where its file would be otherwise.
 */
export function pruneLedger(
  ledger: Pick<AgentRunLedger, "prune">,
  agents: readonly ScheduledAgent[],
  home: (agent: ScheduledAgent) => { root: string },
  servedRoots: readonly string[],
  files: {
    knownPaths: Map<string, string>;
    candidatePaths(root: string, agent: string): string[];
  } = { knownPaths: new Map(), candidatePaths: () => [] }
): void {
  if (agents.length === 0) return;
  const live = {
    roots: new Set(servedRoots),
    agents: new Set<string>(),
    scheduleKeys: new Set<string>(),
    watchKeys: new Set<string>()
  };
  for (const agent of agents) {
    const { root } = home(agent);
    const name = agent.entry.name;
    live.agents.add(`${root}\n${name}`);
    files.knownPaths.set(`${root}\n${name}`, agent.entry.path);
    for (const trigger of agent.entry.triggers ?? []) {
      if (trigger.kind === "schedule") {
        live.scheduleKeys.add(`${root}\n${name}\n${scheduleTriggerKey(trigger)}`);
      } else if (trigger.kind === "folder") {
        live.watchKeys.add(folderTriggerKey(root, name, trigger));
      } else {
        live.watchKeys.add(pullRequestTriggerKey(root, name, trigger));
      }
    }
  }
  ledger.prune({
    ...live,
    retain: (root, agent) =>
      [files.knownPaths.get(`${root}\n${agent}`), ...files.candidatePaths(root, agent)].some(
        (file) => file !== undefined && existsSync(file)
      )
  });
}
