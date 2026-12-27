/**
 * An agent's grants as the permission editor lays them out: connections with
 * their allowed tools, folders with a level, web search, websites, commands,
 * and the rules no control owns, each a row with its identity and the change
 * that gives it back, and the rows against the saved agent's. Read back from the
 * rules (`grant-classify.ts`) and the permission catalog — nothing is stored here.
 */

import { type McpToolHint } from "../../tools/mcp-tool-policy.js";
import { permissionRuleIdentity } from "../../permissions/permission-rule-parse.js";
import { mcpNameSegment } from "../../tools/mcp-tool-names.js";
import { mcpToolLabel } from "../presentation/formatters/tool-labels-agent.js";
import { ANY_WEBSITE, classifyGrant, type ClassifiedGrant } from "./grant-classify.js";
import { grantLabelIn, serverDisplay } from "./grant-label.js";
import { resolveDisplayLocale, type DisplayLocale } from "../../utils/display-locale.js";
import {
  describeAgentGrants,
  type AgentGrantsDescription,
  type GrantItemWire
} from "./grant-summary.js";
import type { PermissionCatalogServerWire } from "./permission-catalog.js";

export type GrantFolderLevel = "read" | "readWrite" | "delete";

export interface GrantRowWire {
  /** The row's identity (its group and subject): the same row in two lists of grants has the same id. */
  rowId: string;
  /** The rules that make up this row (remove them to take the row back to nothing allowed). */
  rules: string[];
  unused: boolean;
  /** The `editAgentGrants` change that gives a removed row back: its own rules, spelled as they were. */
  restore: { kind: "addRules"; rules: string[] };
}

export interface GrantConnectionWire extends GrantRowWire {
  server: string;
  label: string;
  connected: boolean;
  /** The server-wide rule holds: every tool of the server, also ones added later. */
  allTools: boolean;
  /**
   * The server's listed tools, plus granted ones it no longer lists (no `hint`). `allowed` is
   * true for every tool under the server-wide rule. `hint` is the server's own claim, when it
   * made one; it never decides what is allowed.
   */
  tools: Array<{ name: string; label: string; allowed: boolean; hint?: McpToolHint }>;
}

export interface GrantFolderWire extends GrantRowWire {
  path: string;
  label: string;
  level: GrantFolderLevel;
}

export interface GrantCommandWire extends GrantRowWire {
  /** The command as typed; with `pattern`, the rule text whose `*` are wildcards. */
  command: string;
  /** Some rule of the row covers more than the command spelled. */
  pattern?: true;
}

/** One website in one way of using it. */
export interface GrantSiteWire extends GrantRowWire {
  mode: "fetch" | "browser";
  /** Absent for the rule that allows every website. */
  host?: string;
}

export interface GrantOtherWire extends GrantRowWire {
  rule: string;
  label: string;
}

export interface GrantSectionsWire {
  connections: GrantConnectionWire[];
  folders: GrantFolderWire[];
  /** `search` is present when the agent may search the web. */
  web: { search?: GrantRowWire; sites: GrantSiteWire[] };
  commands: GrantCommandWire[];
  other: GrantOtherWire[];
}

/** The rows of the grants against those of the saved agent. */
export interface GrantDiffWire {
  /** Row ids the saved agent has no row for. */
  added: string[];
  /** Row ids both have, made of different rules. */
  changed: string[];
  /** The saved agent's rows that are gone, in the shape of `sections`. */
  removed: GrantSectionsWire;
}

/**
 * Days without a use after which a grant is called unused.
 * @provenance design
 */
export const GRANT_UNUSED_DAYS = 30;
/** @provenance derived One calendar day of elapsed time. */
const DAY_MS = 86_400_000;

export interface GrantSectionsInput {
  catalog: readonly PermissionCatalogServerWire[];
  /** Rule → epoch ms of the latest run that used it (the ledger's). */
  lastUsed?: Readonly<Record<string, number>> | undefined;
  now?: number;
  /** The language of the labels the rows carry. */
  locale?: unknown;
}

/** Unused: a use on record that is at least {@link GRANT_UNUSED_DAYS} old. A rule with no record has no known age. */
export function grantIsUnused(
  rule: string,
  lastUsed: Readonly<Record<string, number>> | undefined,
  now: number
): boolean {
  const at = lastUsed?.[rule];
  return at !== undefined && now - at >= GRANT_UNUSED_DAYS * DAY_MS;
}

/** What every row carries besides its subject. */
function rowOf(
  rowId: string,
  rules: string[],
  input: GrantSectionsInput,
  now: number
): GrantRowWire {
  return {
    rowId,
    rules,
    unused: rules.length > 0 && rules.every((rule) => grantIsUnused(rule, input.lastUsed, now)),
    restore: { kind: "addRules", rules: [...rules] }
  };
}

function connectionsOf(
  grants: ReadonlyArray<{ raw: string; kind: ClassifiedGrant }>,
  input: GrantSectionsInput,
  now: number
): GrantConnectionWire[] {
  const segments = new Set(input.catalog.map((server) => mcpNameSegment(server.id)));
  const known: PermissionCatalogServerWire[] = [...input.catalog];
  // A server only the grants name (not configured now) still gets its row.
  for (const { kind } of grants) {
    if ((kind.kind === "server" || kind.kind === "tool") && !segments.has(kind.segment)) {
      segments.add(kind.segment);
      known.push({
        id: kind.segment,
        label: serverDisplay(kind.segment),
        connected: false,
        rule: `mcp__${kind.segment}`,
        tools: []
      });
    }
  }
  return known.map((server): GrantConnectionWire => {
    const segment = mcpNameSegment(server.id);
    const own = grants.filter(
      ({ kind }) => (kind.kind === "server" || kind.kind === "tool") && kind.segment === segment
    );
    const wide = own.some(({ kind }) => kind.kind === "server");
    const allowedNames = new Set(
      own.flatMap(({ kind }) => (kind.kind === "tool" ? [kind.toolName] : []))
    );
    const tools: GrantConnectionWire["tools"] = server.tools.map((tool) => ({
      name: tool.name,
      label: tool.label,
      allowed: wide || allowedNames.has(tool.name),
      ...(tool.hint ? { hint: tool.hint } : {})
    }));
    // Granted tools the server does not list now keep their rows, so the person can still take them away.
    const listed = new Set(server.tools.map((tool) => tool.name));
    for (const name of allowedNames) {
      if (listed.has(name)) continue;
      const raw = name.slice(`mcp_${segment}_`.length);
      tools.push({ name, label: mcpToolLabel(server.id, raw), allowed: true });
    }
    const rules = own.map(({ raw }) => raw);
    return {
      ...rowOf(`connection:${server.id}`, rules, input, now),
      server: server.id,
      label: server.label,
      connected: server.connected,
      allTools: wide,
      tools
    };
  });
}

const FOLDER_RANK = { files_read: 1, files_write: 2, files_delete: 3 } as const;
const FOLDER_LEVEL: Record<1 | 2 | 3, GrantFolderLevel> = {
  1: "read",
  2: "readWrite",
  3: "delete"
};

function foldersOf(
  grants: ReadonlyArray<{ raw: string; kind: ClassifiedGrant }>,
  input: GrantSectionsInput,
  now: number
): GrantFolderWire[] {
  const byPath = new Map<string, { rank: number; rules: string[] }>();
  for (const { raw, kind } of grants) {
    if (kind.kind !== "folder") continue;
    const row = byPath.get(kind.path) ?? { rank: 0, rules: [] };
    row.rank = Math.max(row.rank, FOLDER_RANK[kind.family]);
    row.rules.push(raw);
    byPath.set(kind.path, row);
  }
  return [...byPath].map(([path, row]) => ({
    ...rowOf(`folder:${path}`, row.rules, input, now),
    path,
    label: path.split("/").filter(Boolean).at(-1) ?? path,
    level: FOLDER_LEVEL[row.rank as 1 | 2 | 3]
  }));
}

/** One row per shown text: an exact rule and a pattern spelled alike share it. */
function commandsOf(
  grants: ReadonlyArray<{ raw: string; kind: ClassifiedGrant }>,
  input: GrantSectionsInput,
  now: number
): GrantCommandWire[] {
  const byText = new Map<string, { pattern: boolean; rules: string[] }>();
  for (const { raw, kind } of grants) {
    if (kind.kind !== "command") continue;
    const row = byText.get(kind.text) ?? { pattern: false, rules: [] };
    row.pattern ||= kind.pattern === true;
    row.rules.push(raw);
    byText.set(kind.text, row);
  }
  return [...byText].map(([command, row]) => ({
    ...rowOf(`command:${command}`, row.rules, input, now),
    command,
    ...(row.pattern ? { pattern: true as const } : {})
  }));
}

function webOf(
  grants: ReadonlyArray<{ raw: string; kind: ClassifiedGrant }>,
  input: GrantSectionsInput,
  now: number
): GrantSectionsWire["web"] {
  const search: string[] = [];
  const sites = new Map<string, { mode: "fetch" | "browser"; host: string; rules: string[] }>();
  for (const { raw, kind } of grants) {
    if (kind.kind === "search") search.push(raw);
    if (kind.kind !== "domain") continue;
    const id = `${kind.mode}:${kind.host}`;
    const site = sites.get(id) ?? { mode: kind.mode, host: kind.host, rules: [] };
    site.rules.push(raw);
    sites.set(id, site);
  }
  // Reading before operating: the order the editor lists them in.
  const ordered = [...sites].sort(
    ([, a], [, b]) => Number(a.mode === "browser") - Number(b.mode === "browser")
  );
  return {
    ...(search.length > 0 ? { search: rowOf("search", search, input, now) } : {}),
    sites: ordered.map(([id, { mode, host, rules }]) => ({
      ...rowOf(id, rules, input, now),
      mode,
      ...(host === ANY_WEBSITE ? {} : { host })
    }))
  };
}

function otherOf(
  grants: ReadonlyArray<{ raw: string; kind: ClassifiedGrant }>,
  input: GrantSectionsInput,
  now: number,
  locale: DisplayLocale
): GrantOtherWire[] {
  const rules = new Set(grants.flatMap(({ raw, kind }) => (kind.kind === "other" ? [raw] : [])));
  return [...rules].map((rule) => ({
    ...rowOf(`other:${rule}`, [rule], input, now),
    rule,
    label: grantLabelIn(rule, locale)
  }));
}

export function buildGrantSections(
  grants: readonly string[],
  input: GrantSectionsInput
): GrantSectionsWire {
  const now = input.now ?? Date.now();
  const classified = grants.map((raw) => ({ raw, kind: classifyGrant(raw) }));
  return {
    connections: connectionsOf(classified, input, now),
    folders: foldersOf(classified, input, now),
    web: webOf(classified, input, now),
    commands: commandsOf(classified, input, now),
    other: otherOf(classified, input, now, resolveDisplayLocale(input.locale))
  };
}

/** Every granted row; a connection with nothing allowed is offered, not granted. */
function grantedRows({ connections, folders, web, commands, other }: GrantSectionsWire) {
  return [
    ...connections.filter((connection) => connection.rules.length > 0),
    ...folders,
    ...(web.search ? [web.search] : []),
    ...web.sites,
    ...commands,
    ...other
  ];
}

const ruleSetOf = (row: GrantRowWire): string =>
  JSON.stringify([...new Set(row.rules.map(permissionRuleIdentity))].sort());

export function diffGrantSections(
  saved: GrantSectionsWire,
  draft: GrantSectionsWire
): GrantDiffWire {
  const before = new Map(grantedRows(saved).map((row) => [row.rowId, row]));
  const added: string[] = [];
  const changed: string[] = [];
  for (const row of grantedRows(draft)) {
    const was = before.get(row.rowId);
    if (!was) added.push(row.rowId);
    else if (ruleSetOf(was) !== ruleSetOf(row)) changed.push(row.rowId);
    before.delete(row.rowId);
  }
  const gone = <Row extends GrantRowWire>(rows: readonly Row[]): Row[] =>
    rows.filter((row) => before.has(row.rowId));
  const { search } = saved.web;
  return {
    added,
    changed,
    removed: {
      connections: gone(saved.connections),
      folders: gone(saved.folders),
      web: {
        ...(search && before.has(search.rowId) ? { search } : {}),
        sites: gone(saved.web.sites)
      },
      commands: gone(saved.commands),
      other: gone(saved.other)
    }
  };
}

export interface AgentGrantsEditorDescription extends AgentGrantsDescription {
  items: Array<GrantItemWire & { unused: boolean }>;
  sections: GrantSectionsWire;
  /** Present when the grants were compared with a saved list. */
  diff?: GrantDiffWire;
}

/** {@link describeAgentGrants} with the editor's sections and the unused verdict of every rule. */
export function describeAgentGrantsForEditor(
  grants: readonly string[],
  locale: unknown,
  input: GrantSectionsInput & { saved?: readonly string[] | undefined }
): AgentGrantsEditorDescription {
  const now = input.now ?? Date.now();
  const sections = buildGrantSections(grants, { ...input, locale, now });
  const saved = input.saved && buildGrantSections(input.saved, { ...input, locale, now });
  const described = describeAgentGrants(grants, locale);
  return {
    summary: described.summary,
    items: described.items.map((item) => ({
      ...item,
      unused: grantIsUnused(item.rule, input.lastUsed, now)
    })),
    sections,
    ...(saved ? { diff: diffGrantSections(saved, sections) } : {})
  };
}
