/**
 * The permission editor's wire: `describeAgentGrants` (one sentence, the rules
 * by section, per-rule `unused`, the rows against the saved agent's) and
 * `editAgentGrants` (one change applied to
 * a grant list) of `packages/runtime/src/agent/agent-runs/agents-wire.ts`. The runtime
 * owns the rule grammar and the unused verdict; this only decodes
 * tolerantly — a malformed entry is dropped, never the list — and names the
 * changes a click asks for.
 */

import { isRecord } from "./is-record.js";

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** How a tool or family may act: it only reads, it changes things, or it can remove things. */
export type AgentToolAccess = "read" | "write" | "delete";

function readAccess(value: unknown): AgentToolAccess | undefined {
  return value === "read" || value === "write" || value === "delete" ? value : undefined;
}

/** Delete is its own level and never the default. */
export type FolderLevel = "read" | "readWrite" | "delete";
export const FOLDER_LEVELS: readonly FolderLevel[] = ["read", "readWrite", "delete"];

/** What a tool's server says about it: a claim, never a class the client trusts. */
export type McpToolHint = "reads" | "destructive";

export function readToolHint(value: unknown): McpToolHint | undefined {
  return value === "reads" || value === "destructive" ? value : undefined;
}

export interface GrantToolView {
  name: string;
  label: string;
  allowed: boolean;
  /** Present only when the server declared it. */
  hint?: McpToolHint;
}

/** A row's identity, its rules, the runtime's verdict on their use and the change that gives it back. */
export interface GrantRowFacts {
  rowId: string;
  rules: string[];
  /** Sent back unchanged to restore a removed row. */
  restore: GrantChange;
  /** Not used for long enough that the runtime offers removal. */
  unused: boolean;
}

export interface GrantConnectionView extends GrantRowFacts {
  server: string;
  label: string;
  connected: boolean;
  /** The server-wide rule holds: every tool, also ones added later. */
  allTools: boolean;
  tools: GrantToolView[];
}

/** A connection is its tools: granted when the server-wide rule or any tool rule holds. */
export function connectionGranted(connection: GrantConnectionView): boolean {
  return (
    connection.allTools ||
    connection.rules.length > 0 ||
    connection.tools.some((tool) => tool.allowed)
  );
}

export interface GrantFolderView extends GrantRowFacts {
  path: string;
  label: string;
  level: FolderLevel;
}

export interface GrantCommandView extends GrantRowFacts {
  command: string;
  /** Some rule of the row covers more than the command spelled. */
  pattern: boolean;
}

export interface GrantSiteView extends GrantRowFacts {
  mode: "fetch" | "browser";
  /** Absent for the rule that allows every website. */
  host?: string;
}

export interface GrantOtherView extends GrantRowFacts {
  rule: string;
  label: string;
}

export interface GrantSectionsView {
  connections: GrantConnectionView[];
  folders: GrantFolderView[];
  web: { search?: GrantRowFacts; sites: GrantSiteView[] };
  commands: GrantCommandView[];
  other: GrantOtherView[];
}

export interface GrantItemView {
  rule: string;
  /** `connections`, `files`, `web`, `commands` or `other`. */
  section: string;
  family: string;
  access?: AgentToolAccess;
  label: string;
  subject?: string;
  unused: boolean;
}

export interface GrantsDescriptionView {
  summary: string;
  items: GrantItemView[];
  sections: GrantSectionsView;
  /** Absent when no saved list was compared with. */
  diff?: GrantDiff;
}

/** The runtime's comparison of the grants with the saved agent's, by row id. */
export interface GrantDiff {
  added: ReadonlySet<string>;
  changed: ReadonlySet<string>;
  /** The saved rows that are gone. */
  removed: GrantSectionsView;
}

export const EMPTY_GRANT_SECTIONS: GrantSectionsView = {
  connections: [],
  folders: [],
  web: { sites: [] },
  commands: [],
  other: []
};

export const NO_GRANT_DIFF: GrantDiff = {
  added: new Set(),
  changed: new Set(),
  removed: EMPTY_GRANT_SECTIONS
};

/** How many rows the sections grant; a connection with nothing allowed is none. */
export function grantRowCount(sections: GrantSectionsView): number {
  const { connections, folders, web, commands, other } = sections;
  return (
    connections.filter(connectionGranted).length +
    folders.length +
    (web.search ? 1 : 0) +
    web.sites.length +
    commands.length +
    other.length
  );
}

export function diffCounts(diff: GrantDiff): { added: number; removed: number; changed: number } {
  return {
    added: diff.added.size,
    removed: grantRowCount(diff.removed),
    changed: diff.changed.size
  };
}

/** The row every list entry starts from; undefined for one without an identity or a restore. */
function facts(entry: unknown): (GrantRowFacts & { raw: Record<string, unknown> }) | undefined {
  if (!isRecord(entry)) return undefined;
  const rowId = text(entry.rowId);
  const restore = isRecord(entry.restore) && text(entry.restore.kind) ? entry.restore : undefined;
  return rowId && restore
    ? {
        raw: entry,
        rowId,
        rules: strings(entry.rules),
        unused: entry.unused === true,
        restore: restore as GrantChange
      }
    : undefined;
}

function readConnection(value: unknown): GrantConnectionView[] {
  const row = facts(value);
  const server = row && text(row.raw.server);
  if (!row || !server) return [];
  const { raw: entry, ...shared } = row;
  const tools = (Array.isArray(entry.tools) ? entry.tools : []).flatMap((tool) => {
    const name = isRecord(tool) ? text(tool.name) : undefined;
    if (!isRecord(tool) || !name) return [];
    const hint = readToolHint(tool.hint);
    return [
      {
        name,
        label: text(tool.label) ?? name,
        allowed: tool.allowed === true,
        ...(hint ? { hint } : {})
      }
    ];
  });
  return [
    {
      server,
      label: text(entry.label) ?? server,
      connected: entry.connected === true,
      allTools: entry.allTools === true,
      tools,
      ...shared
    }
  ];
}

function readFolder(value: unknown): GrantFolderView[] {
  const row = facts(value);
  const path = row && text(row.raw.path);
  const level = row && FOLDER_LEVELS.find((candidate) => candidate === row.raw.level);
  if (!row || !path || !level) return [];
  const { raw, ...shared } = row;
  return [{ path, label: text(raw.label) ?? path, level, ...shared }];
}

function readSite(value: unknown): GrantSiteView[] {
  const row = facts(value);
  const mode = row?.raw.mode;
  if (!row || (mode !== "fetch" && mode !== "browser")) return [];
  const { raw, ...shared } = row;
  const host = text(raw.host);
  return [{ mode, ...(host ? { host } : {}), ...shared }];
}

function readCommand(value: unknown): GrantCommandView[] {
  const row = facts(value);
  const command = row && text(row.raw.command);
  if (!row || !command) return [];
  const { raw, ...shared } = row;
  return [{ command, pattern: raw.pattern === true, ...shared }];
}

function readOther(value: unknown): GrantOtherView[] {
  const row = facts(value);
  const rule = row && text(row.raw.rule);
  if (!row || !rule) return [];
  const { raw, ...shared } = row;
  return [{ rule, label: text(raw.label) ?? rule, ...shared }];
}

function readSections(value: unknown): GrantSectionsView {
  if (!isRecord(value)) return EMPTY_GRANT_SECTIONS;
  const list = (entry: unknown): unknown[] => (Array.isArray(entry) ? entry : []);
  const web = isRecord(value.web) ? value.web : {};
  const search = facts(web.search);
  return {
    connections: list(value.connections).flatMap(readConnection),
    folders: list(value.folders).flatMap(readFolder),
    web: {
      ...(search
        ? {
            search: {
              rowId: search.rowId,
              rules: search.rules,
              unused: search.unused,
              restore: search.restore
            }
          }
        : {}),
      sites: list(web.sites).flatMap(readSite)
    },
    commands: list(value.commands).flatMap(readCommand),
    other: list(value.other).flatMap(readOther)
  };
}

function readDiff(value: unknown): GrantDiff | undefined {
  return isRecord(value)
    ? {
        added: new Set(strings(value.added)),
        changed: new Set(strings(value.changed)),
        removed: readSections(value.removed)
      }
    : undefined;
}

/** A `describeAgentGrants` result; null for a failure. */
export function readGrantsDescription(result: unknown): GrantsDescriptionView | null {
  if (!isRecord(result) || result.success !== true) return null;
  const items = (Array.isArray(result.items) ? result.items : []).flatMap((entry) => {
    const rule = isRecord(entry) ? text(entry.rule) : undefined;
    if (!isRecord(entry) || !rule) return [];
    const access = readAccess(entry.access);
    const subject = text(entry.subject);
    return [
      {
        rule,
        section: text(entry.section) ?? "other",
        family: text(entry.family) ?? "other",
        ...(access ? { access } : {}),
        label: text(entry.label) ?? rule,
        ...(subject ? { subject } : {}),
        unused: entry.unused === true
      }
    ];
  });
  const diff = readDiff(result.diff);
  return {
    summary: typeof result.summary === "string" ? result.summary : "",
    items,
    sections: readSections(result.sections),
    ...(diff ? { diff } : {})
  };
}

/** One edit of a grant list; the runtime applies it (`editAgentGrants`). */
export type GrantChange =
  | { kind: "tool"; server: string; tool: string; allowed: boolean }
  /** The server-wide rule: every tool, also ones the server adds later. */
  | { kind: "serverWide"; server: string; on: boolean }
  | { kind: "removeServer"; server: string }
  /** `level: null` removes the folder. */
  | { kind: "folder"; path: string; level: FolderLevel | null }
  | { kind: "webSearch"; on: boolean }
  /** `host` omitted means any website. */
  | { kind: "domain"; mode: "fetch" | "browser"; host?: string; add: boolean }
  /** One command, meant literally; removing takes away its whole row. */
  | { kind: "command"; text: string; add: boolean }
  /** A command rule in which `*` and `:*` are wildcards. */
  | { kind: "commandPattern"; text: string; add: boolean }
  | { kind: "removeRule"; rule: string }
  | { kind: "addRules"; rules: string[] };

/** An `editAgentGrants` result: the new grant list; null for a failure. */
export function readEditedGrants(result: unknown): string[] | null {
  if (!isRecord(result) || result.success !== true || !Array.isArray(result.grants)) return null;
  return strings(result.grants);
}

/** The latest use among `rules` (epoch ms); undefined when none was ever used. */
export function lastUsedOf(
  rules: readonly string[],
  lastUsedAt: Readonly<Record<string, number>> | undefined
): number | undefined {
  const times = rules.flatMap((rule) => {
    const at = lastUsedAt?.[rule];
    return at === undefined ? [] : [at];
  });
  return times.length === 0 ? undefined : Math.max(...times);
}

export type GrantUse =
  { kind: "new" } | { kind: "never" } | { kind: "used"; at: number; unused: boolean };

/**
 * How a row's rules were used. A rule the agent does not have saved yet is
 * `new`; one with no run behind it is `never`; otherwise the last use, with
 * the runtime's verdict on whether it is unused.
 */
export function grantUse(
  facts: { rules: readonly string[]; unused: boolean },
  saved: readonly string[],
  lastUsedAt: Readonly<Record<string, number>> | undefined
): GrantUse {
  if (facts.rules.some((rule) => !saved.includes(rule))) return { kind: "new" };
  const at = lastUsedOf(facts.rules, lastUsedAt);
  if (at === undefined) return { kind: "never" };
  return { kind: "used", at, unused: facts.unused };
}

/** @provenance derived Milliseconds in a calendar day (24 × 60 × 60 × 1000). */
const DAY_MS = 86_400_000;

/** Whole days since `at`, at least 0. */
export function daysSince(at: number, now: number): number {
  return Math.max(0, Math.floor((now - at) / DAY_MS));
}
