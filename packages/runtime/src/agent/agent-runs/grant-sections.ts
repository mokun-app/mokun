/**
 * An agent's grants as the permission editor lays them out: connections with
 * their allowed tools, folders with a level, web search, websites, commands,
 * and the rules no control owns. Read back from the rules
 * (`grant-classify.ts`) and the permission catalog — nothing is stored here.
 */

import { type McpToolHint } from "../../tools/mcp-tool-policy.js";
import { mcpNameSegment } from "../../tools/mcp-tool-names.js";
import { mcpToolLabel } from "../presentation/formatters/tool-labels-agent.js";
import { classifyGrant, type ClassifiedGrant } from "./grant-classify.js";
import { serverDisplay } from "./grant-label.js";
import {
  describeAgentGrants,
  type AgentGrantsDescription,
  type GrantItemWire
} from "./grant-summary.js";
import type { PermissionCatalogServerWire } from "./permission-catalog.js";

export type GrantFolderLevel = "read" | "readWrite" | "delete";

export interface GrantConnectionWire {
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
  /** The rules that make up this row (remove them to take the row back to nothing allowed). */
  rules: string[];
  unused: boolean;
}

export interface GrantFolderWire {
  path: string;
  label: string;
  level: GrantFolderLevel;
  rules: string[];
  unused: boolean;
}

export interface GrantCommandWire {
  /** The command as typed; with `pattern`, the rule text whose `*` are wildcards. */
  command: string;
  /** Some rule of the row covers more than the command spelled. */
  pattern?: true;
  rules: string[];
  unused: boolean;
}

export interface GrantSectionsWire {
  connections: GrantConnectionWire[];
  folders: GrantFolderWire[];
  web: { search: boolean; fetchDomains: string[]; browserDomains: string[] };
  commands: GrantCommandWire[];
  other: string[];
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
      server: server.id,
      label: server.label,
      connected: server.connected,
      allTools: wide,
      tools,
      rules,
      unused: rules.length > 0 && rules.every((rule) => grantIsUnused(rule, input.lastUsed, now))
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
    path,
    label: path.split("/").filter(Boolean).at(-1) ?? path,
    level: FOLDER_LEVEL[row.rank as 1 | 2 | 3],
    rules: row.rules,
    unused: row.rules.every((rule) => grantIsUnused(rule, input.lastUsed, now))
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
    command,
    ...(row.pattern ? { pattern: true as const } : {}),
    rules: row.rules,
    unused: row.rules.every((rule) => grantIsUnused(rule, input.lastUsed, now))
  }));
}

export function buildGrantSections(
  grants: readonly string[],
  input: GrantSectionsInput
): GrantSectionsWire {
  const now = input.now ?? Date.now();
  const classified = grants.map((raw) => ({ raw, kind: classifyGrant(raw) }));
  const texts = (pick: (kind: ClassifiedGrant) => string | undefined) => [
    ...new Set(classified.flatMap(({ kind }) => pick(kind) ?? []))
  ];
  return {
    connections: connectionsOf(classified, input, now),
    folders: foldersOf(classified, input, now),
    web: {
      search: classified.some(({ kind }) => kind.kind === "search"),
      fetchDomains: texts((k) => (k.kind === "domain" && k.mode === "fetch" ? k.host : undefined)),
      browserDomains: texts((k) =>
        k.kind === "domain" && k.mode === "browser" ? k.host : undefined
      )
    },
    commands: commandsOf(classified, input, now),
    other: classified.filter(({ kind }) => kind.kind === "other").map(({ raw }) => raw)
  };
}

export interface AgentGrantsEditorDescription extends AgentGrantsDescription {
  items: Array<GrantItemWire & { unused: boolean }>;
  sections: GrantSectionsWire;
}

/** {@link describeAgentGrants} with the editor's sections and the unused verdict of every rule. */
export function describeAgentGrantsForEditor(
  grants: readonly string[],
  locale: unknown,
  input: GrantSectionsInput
): AgentGrantsEditorDescription {
  const now = input.now ?? Date.now();
  const sections = buildGrantSections(grants, { ...input, now });
  const described = describeAgentGrants(grants, locale);
  return {
    summary: described.summary,
    items: described.items.map((item) => ({
      ...item,
      unused: grantIsUnused(item.rule, input.lastUsed, now)
    })),
    sections
  };
}
