/**
 * The permission editor's wire: `describeAgentGrants` (one sentence, the rules
 * by section, per-rule `unused`) and `editAgentGrants` (one change applied to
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

/** The rules behind a row and the runtime's verdict on their use. */
interface GrantRowFacts {
  rules: string[];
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

export interface GrantOtherView extends GrantRowFacts {
  rule: string;
  label: string;
}

export interface GrantSectionsView {
  connections: GrantConnectionView[];
  folders: GrantFolderView[];
  web: { search: boolean; fetchDomains: string[]; browserDomains: string[] };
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
}

export const EMPTY_GRANT_SECTIONS: GrantSectionsView = {
  connections: [],
  folders: [],
  web: { search: false, fetchDomains: [], browserDomains: [] },
  commands: [],
  other: []
};

function facts(entry: Record<string, unknown>, fallbackRule?: string): GrantRowFacts {
  const rules = strings(entry.rules);
  const single = text(entry.rule) ?? fallbackRule;
  return {
    rules: rules.length > 0 ? rules : single ? [single] : [],
    unused: entry.unused === true
  };
}

function readConnection(entry: unknown): GrantConnectionView[] {
  const server = isRecord(entry) ? text(entry.server) : undefined;
  if (!isRecord(entry) || !server) return [];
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
      ...facts(entry)
    }
  ];
}

function readFolder(entry: unknown): GrantFolderView[] {
  const path = isRecord(entry) ? text(entry.path) : undefined;
  const level = isRecord(entry)
    ? FOLDER_LEVELS.find((candidate) => candidate === entry.level)
    : undefined;
  if (!isRecord(entry) || !path || !level) return [];
  return [{ path, label: text(entry.label) ?? path, level, ...facts(entry) }];
}

function readCommand(entry: unknown): GrantCommandView[] {
  const command = isRecord(entry) ? text(entry.command) : undefined;
  return isRecord(entry) && command
    ? [{ command, pattern: entry.pattern === true, ...facts(entry) }]
    : [];
}

function readOther(entry: unknown): GrantOtherView[] {
  if (typeof entry === "string") {
    return entry ? [{ rule: entry, label: entry, rules: [entry], unused: false }] : [];
  }
  const rule = isRecord(entry) ? text(entry.rule) : undefined;
  return isRecord(entry) && rule
    ? [{ rule, label: text(entry.label) ?? rule, ...facts(entry, rule) }]
    : [];
}

function readSections(value: unknown): GrantSectionsView {
  if (!isRecord(value)) return EMPTY_GRANT_SECTIONS;
  const list = (entry: unknown): unknown[] => (Array.isArray(entry) ? entry : []);
  const web = isRecord(value.web) ? value.web : {};
  return {
    connections: list(value.connections).flatMap(readConnection),
    folders: list(value.folders).flatMap(readFolder),
    web: {
      search: web.search === true,
      fetchDomains: strings(web.fetchDomains),
      browserDomains: strings(web.browserDomains)
    },
    commands: list(value.commands).flatMap(readCommand),
    other: list(value.other).flatMap(readOther)
  };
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
  return {
    summary: typeof result.summary === "string" ? result.summary : "",
    items,
    sections: readSections(result.sections)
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

/** The runtime's name for the rule that allows every website (`classifyGrant`). */
export const ANY_WEBSITE = "*";

/** The `domain` change for one site; "All websites" names no host. */
export function siteChange(
  domain: string,
  mode: "fetch" | "browser",
  add: boolean
): Extract<GrantChange, { kind: "domain" }> {
  return domain === ANY_WEBSITE
    ? { kind: "domain", mode, add }
    : { kind: "domain", mode, host: domain, add };
}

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
