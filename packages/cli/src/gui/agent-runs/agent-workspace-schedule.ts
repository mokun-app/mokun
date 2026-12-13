// ── Scheduled code workspaces ───────────────────────────────────────────────
// `listScheduledWorkspaces`: which of the workspaces a client names have agents
// whose triggers need a running code runtime. Read through the same catalog and
// trigger rules the runtime's own status uses, so clients parse nothing.
import { statSync } from "node:fs";
import path from "node:path";

import {
  noteSuppressedError,
  type ScheduledWorkspacePlanWire,
  type ScheduledWorkspaceWire
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "../gui-runtime-context.js";
import { AgentRunLedger } from "./agent-run-ledger.js";
import {
  agentOwnPaused,
  keepsRuntimeAlive,
  loadProjectAgents,
  nextRunOf
} from "./agent-catalog.js";

/** @provenance cap Workspaces one call inspects; each costs a directory scan. */
const MAX_WORKSPACES = 32;

function isDirectory(dir: string): boolean {
  try {
    return statSync(dir).isDirectory();
  } catch (error) {
    noteSuppressedError("agent-workspace-schedule.isDirectory", error, "probe");
    return false;
  }
}

/** The workspace's own agents with a trigger that can still fire; nothing for none. */
export function scheduledWorkspace(
  ctx: Pick<GuiRuntimeContext, "configDir"> & Partial<Pick<GuiRuntimeContext, "settings">>,
  root: string,
  now: Date = new Date(),
  ledger: Pick<AgentRunLedger, "pausedOf"> = new AgentRunLedger(ctx.configDir)
): ScheduledWorkspaceWire | undefined {
  const project = { projectId: "", root };
  const alive = loadProjectAgents(ctx, project).agents.filter(
    (entry) => entry.source === "project" && keepsRuntimeAlive(ctx, project, entry, now)
  );
  if (alive.length === 0) return undefined;
  // Only an agent that is not paused has a next run to show.
  const agents = alive.filter((entry) => !agentOwnPaused(ledger, root, entry));
  let nextRunAt: string | undefined;
  for (const entry of agents) {
    const next = nextRunOf(entry, now);
    if (next && (!nextRunAt || next < nextRunAt)) nextRunAt = next;
  }
  return { path: root, keepAlive: true, ...(nextRunAt ? { nextRunAt } : {}) };
}

export function listScheduledWorkspaces(
  ctx: Pick<GuiRuntimeContext, "configDir"> & Partial<Pick<GuiRuntimeContext, "settings">>,
  paths: readonly unknown[],
  now: Date = new Date(),
  slots?: number
): { workspaces: ScheduledWorkspaceWire[]; plan: ScheduledWorkspacePlanWire } {
  const roots = new Set<string>();
  for (const candidate of paths) {
    if (typeof candidate !== "string" || !path.isAbsolute(candidate)) continue;
    const root = path.resolve(candidate);
    if (isDirectory(root)) roots.add(root);
    if (roots.size >= MAX_WORKSPACES) break;
  }
  const out: ScheduledWorkspaceWire[] = [];
  const ledger = new AgentRunLedger(ctx.configDir);
  for (const root of roots) {
    try {
      const found = scheduledWorkspace(ctx, root, now, ledger);
      if (found) out.push(found);
    } catch (error) {
      noteSuppressedError("agent-workspace-schedule.scan", error, "best-effort");
    }
  }
  const keepable = out.filter((entry) => entry.keepAlive).map((entry) => entry.path);
  const keepCount = slots === undefined ? keepable.length : Math.max(0, Math.floor(slots));
  return {
    workspaces: out,
    plan: { keep: keepable.slice(0, keepCount), dropped: keepable.slice(keepCount) }
  };
}
