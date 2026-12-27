/**
 * What the permission editor marks in place: the rows of the draft grants
 * against the rows of the saved ones, both read through `describeAgentGrants`.
 * A row is identified by its group and subject (server, path, site, command,
 * rule) — never by its rules, which change when its level does. The draft stays
 * the plain rule list; a removed row exists only here, and `restore` is the
 * list of edits that gives it back.
 */

import {
  connectionGranted,
  siteChange,
  type GrantChange,
  type GrantConnectionView,
  type GrantSectionsView
} from "./agent-grant-sections.js";

export type GrantGroupId = "connections" | "files" | "web" | "commands" | "other";

/** The web group's "search the web" switch is one row without a site. */
export const WEB_SEARCH_KEY = "search";

export interface GrantRowSnapshot {
  group: GrantGroupId;
  key: string;
  /** The runtime's label; the search row has none. */
  label: string;
  /** What the row grants (a level, the web modes of a site, a command's breadth): a different one is an edit. */
  level: string;
  restore: GrantChange[];
}

export interface GrantDiff {
  /** Row ids (`rowId`) the saved agent has no row for. */
  added: ReadonlySet<string>;
  /** Row ids both have, at a different level. */
  changed: ReadonlySet<string>;
  /** Saved rows the draft no longer has. */
  removed: readonly GrantRowSnapshot[];
}

export const NO_GRANT_DIFF: GrantDiff = { added: new Set(), changed: new Set(), removed: [] };

export const rowId = (group: GrantGroupId, key: string): string => `${group}:${key}`;

const addRules = (rules: readonly string[]): GrantChange[] => [
  { kind: "addRules", rules: [...rules] }
];

/** What a connection grants: every tool, or the allowed tool names. */
const connectionScope = (connection: GrantConnectionView): string =>
  connection.allTools
    ? "*"
    : connection.tools
        .filter((tool) => tool.allowed)
        .map((tool) => tool.name)
        .sort()
        .join("\n");

/** Every granted row of the sections; a connection with nothing allowed is no row. */
export function rowSnapshots(sections: GrantSectionsView): GrantRowSnapshot[] {
  const rows: GrantRowSnapshot[] = [];
  for (const connection of sections.connections) {
    if (!connectionGranted(connection)) continue;
    rows.push({
      group: "connections",
      key: connection.server,
      label: connection.label,
      level: connectionScope(connection),
      restore: addRules(connection.rules)
    });
  }
  for (const folder of sections.folders) {
    rows.push({
      group: "files",
      key: folder.path,
      label: folder.label,
      level: folder.level,
      restore: addRules(folder.rules)
    });
  }
  const { web } = sections;
  if (web.search) {
    rows.push({
      group: "web",
      key: WEB_SEARCH_KEY,
      label: "",
      level: "on",
      restore: [{ kind: "webSearch", on: true }]
    });
  }
  for (const domain of new Set([...web.fetchDomains, ...web.browserDomains])) {
    const modes = (["fetch", "browser"] as const).filter((mode) =>
      (mode === "fetch" ? web.fetchDomains : web.browserDomains).includes(domain)
    );
    rows.push({
      group: "web",
      key: domain,
      label: domain,
      level: modes.join("+"),
      restore: modes.map((mode) => siteChange(domain, mode, true))
    });
  }
  for (const entry of sections.commands) {
    rows.push({
      group: "commands",
      key: entry.command,
      label: entry.command,
      level: entry.pattern ? "pattern" : "exact",
      restore: addRules(entry.rules)
    });
  }
  for (const entry of sections.other) {
    rows.push({
      group: "other",
      key: entry.rule,
      label: entry.label,
      level: "",
      restore: addRules(entry.rules)
    });
  }
  return rows;
}

/** The draft's rows against the saved ones; nothing to mark for an agent that is not saved yet. */
export function diffGrantSections(
  saved: GrantSectionsView | null,
  draft: GrantSectionsView
): GrantDiff {
  if (saved === null) return NO_GRANT_DIFF;
  const before = new Map(rowSnapshots(saved).map((row) => [rowId(row.group, row.key), row]));
  const added = new Set<string>();
  const changed = new Set<string>();
  for (const row of rowSnapshots(draft)) {
    const id = rowId(row.group, row.key);
    const was = before.get(id);
    if (!was) added.add(id);
    else if (was.level !== row.level) changed.add(id);
    before.delete(id);
  }
  return { added, changed, removed: [...before.values()] };
}

export interface GrantDiffCounts {
  added: number;
  removed: number;
  changed: number;
}

export function diffCounts(diff: GrantDiff): GrantDiffCounts {
  return { added: diff.added.size, removed: diff.removed.length, changed: diff.changed.size };
}
