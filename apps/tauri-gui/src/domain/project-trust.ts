/**
 * What the open project wants to start and the user has not decided on: its connectors
 * (runtime `getPendingMcpProjectServers`) and its hooks (`getProjectExtras`).
 */

import { isRecord } from "./is-record.js";
import { readHookSources, type ProjectHook, type ProjectHookSource } from "./project-hooks.js";

export interface PendingMcpServer {
  name: string;
  /** What it starts; null when the runtime named nothing. */
  commandSummary: string | null;
  sourcePath: string | null;
  /** A global server of this name launches differently and keeps running until this one is started. */
  replacesGlobal: boolean;
  /** Named like a built-in server: approving runs Mokun's own one in this project. */
  reservedName: boolean;
  /** Sent back on trust so only the reviewed launch is approved; without it the row cannot be ticked. */
  launchDigest: string | null;
  /** Tools whose declaration changed since the user allowed the server; empty for a not-yet-trusted server. */
  toolSurfaceChanged: string[];
}

function nonEmpty(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Reads one runtime `PendingMcpServerWire` entry (`server` nested, shape pinned
 * by `contracts/mcp-pending-trust-wire.json`). Lenient: the name is required,
 * everything else degrades, since dropping an entry would fail open on a trust decision.
 */
export function readPendingMcpServer(value: unknown): PendingMcpServer | null {
  if (!isRecord(value) || !isRecord(value.server)) return null;
  const server = value.server;
  const name = nonEmpty(server.name);
  if (!name) return null;
  return {
    name,
    commandSummary:
      nonEmpty(value.commandSummary) ?? nonEmpty(server.command) ?? nonEmpty(server.url),
    sourcePath: nonEmpty(value.sourcePath),
    replacesGlobal: value.replacesGlobal === true,
    reservedName: value.reservedName === true,
    launchDigest: nonEmpty(value.launchDigest),
    toolSurfaceChanged: Array.isArray(value.toolSurfaceChanged)
      ? value.toolSurfaceChanged.flatMap((tool) => nonEmpty(tool) ?? [])
      : []
  };
}

/** Connectors and hooks the user decides on together. */
export interface ProjectTrustChoice {
  servers: PendingMcpServer[];
  hooks: ProjectHookSource[];
}

export const NOTHING_WAITS: ProjectTrustChoice = { servers: [], hooks: [] };

export const isEmptyChoice = ({ servers, hooks }: ProjectTrustChoice): boolean =>
  servers.length === 0 && hooks.length === 0;

/** The part of `choice` that passes; a source keeps only its passing hooks. */
export function filterChoice(
  choice: ProjectTrustChoice,
  server: (entry: PendingMcpServer) => boolean,
  hook: (entry: ProjectHook) => boolean
): ProjectTrustChoice {
  return {
    servers: choice.servers.filter(server),
    hooks: choice.hooks
      .map((source) => ({ ...source, hooks: source.hooks.filter(hook) }))
      .filter((source) => source.hooks.length > 0)
  };
}

/** How much of the project starts nothing by itself. */
export const FOUND_KINDS = ["agents", "commands", "skills", "denyRules"] as const;
export type ProjectFound = Record<(typeof FOUND_KINDS)[number], number>;
export const NOTHING_FOUND: ProjectFound = { agents: 0, commands: 0, skills: 0, denyRules: 0 };

export function readProjectExtras(value: unknown): {
  hooks: ProjectHookSource[];
  found: ProjectFound;
} {
  const record = isRecord(value) ? value : {};
  const counts = isRecord(record.found) ? record.found : {};
  const count = (kind: keyof ProjectFound): number => {
    const number = counts[kind];
    return typeof number === "number" ? number : 0;
  };
  return {
    hooks: readHookSources(record.hooks),
    found: {
      agents: count("agents"),
      commands: count("commands"),
      skills: count("skills"),
      denyRules: count("denyRules")
    }
  };
}
