import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import { COMPONENT_MARK } from "./design-system-components.js";

/**
 * What a design's system took from its source since its pages were written.
 * The sync of a design whose system comes from a codebase
 * (`cli/design/design-source-sync.ts`) records every component and token that
 * changed in `.mokun-system-sync.json` at the design's root; a page is outdated
 * when it uses one of them and was written before the change. The fact is
 * report-only: nothing here rewrites a page, and a page rewritten later is no
 * longer outdated by the change (its time passed it).
 */

export const SYSTEM_SYNC_FILE = ".mokun-system-sync.json";

/** A component (its `data-component` id) or a token (its name without the dashes) the source changed. */
export interface SystemChange {
  kind: "component" | "token";
  name: string;
  /** When the sync saw the change (ms epoch). */
  at: number;
}

/** The parts of the system a sync touched, in the order it met them. */
export interface SystemDrift {
  components: string[];
  tokens: string[];
}

export interface SystemSyncState {
  /** Hash of the workspace's design-system sources at the last copy into the design. */
  system?: string;
  /** Hash of each code component's source file when its snippet was last built. */
  components: Record<string, string>;
  /** Components rebuilt in the design since the last system copy (a copy puts the workspace's snippets back). */
  rebuilt: string[];
  /** Components whose source changed and whose snippet is not rebuilt yet (a bound, or no browser to render it). */
  pending: string[];
  /** Changes in time order, newest last, bounded. */
  changes: SystemChange[];
  /** What the newest sync that changed anything touched (bounded): the notice's line. */
  latest?: SystemDrift;
}

/**
 * Changes kept; the oldest go first (a page older than all of them is outdated anyway).
 * @provenance cap
 */
const MAX_CHANGES = 400;
/**
 * Names the notice lists per kind.
 * @provenance cap
 */
export const MAX_DRIFT_NAMES = 12;
/**
 * Bytes of a page scanned for the parts it uses (a page is a few hundred kB at most).
 * @provenance cap
 */
const MAX_PAGE_SCAN_BYTES = 2 * 1024 * 1024;

const EMPTY: SystemSyncState = { components: {}, rebuilt: [], pending: [], changes: [] };

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

function driftOf(value: unknown): SystemDrift | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const drift = {
    components: strings(record.components).slice(0, MAX_DRIFT_NAMES),
    tokens: strings(record.tokens).slice(0, MAX_DRIFT_NAMES)
  };
  return drift.components.length + drift.tokens.length > 0 ? drift : undefined;
}

function changeOf(value: unknown): SystemChange[] {
  const record = asRecord(value);
  if (!record || typeof record.name !== "string" || typeof record.at !== "number") return [];
  if (record.kind !== "component" && record.kind !== "token") return [];
  return [{ kind: record.kind, name: record.name, at: record.at }];
}

/** The sync state at a design's root; empty when there is none or it cannot be read. */
export function readSystemSync(projectRoot: string): SystemSyncState {
  const file = path.join(projectRoot, SYSTEM_SYNC_FILE);
  try {
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return EMPTY;
    const raw = asRecord(JSON.parse(readFileSync(file, "utf8")));
    if (!raw) return EMPTY;
    const hashes = asRecord(raw.components) ?? {};
    const latest = driftOf(raw.latest);
    return {
      ...(typeof raw.system === "string" ? { system: raw.system } : {}),
      components: Object.fromEntries(
        Object.entries(hashes).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string"
        )
      ),
      rebuilt: strings(raw.rebuilt),
      pending: strings(raw.pending),
      changes: (Array.isArray(raw.changes) ? raw.changes : []).flatMap(changeOf),
      ...(latest ? { latest } : {})
    };
  } catch (error) {
    noteSuppressedError("design-system-drift.read", error, "probe");
    return EMPTY;
  }
}

export function writeSystemSync(projectRoot: string, state: SystemSyncState): void {
  writeFileAtomic(path.join(projectRoot, SYSTEM_SYNC_FILE), `${JSON.stringify(state, null, 2)}\n`);
}

const unique = (names: readonly string[]): string[] => [...new Set(names)];

/** `state` with `drift` recorded at `at`: appended to the changes, and the notice's latest line. */
export function withSystemChanges(
  state: SystemSyncState,
  drift: SystemDrift,
  at: number
): SystemSyncState {
  const components = unique(drift.components);
  const tokens = unique(drift.tokens);
  if (components.length + tokens.length === 0) return state;
  const added: SystemChange[] = [
    ...components.map((name) => ({ kind: "component" as const, name, at })),
    ...tokens.map((name) => ({ kind: "token" as const, name, at }))
  ];
  return {
    ...state,
    changes: [...state.changes, ...added].slice(-MAX_CHANGES),
    latest: {
      components: components.slice(0, MAX_DRIFT_NAMES),
      tokens: tokens.slice(0, MAX_DRIFT_NAMES)
    }
  };
}

/** What the newest sync of the design at `projectRoot` changed, for the notice. */
export function latestSystemDrift(projectRoot: string): SystemDrift | undefined {
  return readSystemSync(projectRoot).latest;
}

const COMPONENT_REFS = new RegExp(`${COMPONENT_MARK}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "g");
const TOKEN_REFS = /var\(\s*--([\w-]+)/g;

/**
 * The part of the changes a page written at `modifiedAt` (ms epoch) still
 * shows the old version of: the components it carries by `data-component` and
 * the tokens it reads by `var(--name)`. Null when it uses none of them.
 */
export function pageDrift(
  html: string,
  modifiedAt: number,
  changes: readonly SystemChange[]
): SystemDrift | null {
  const pending = changes.filter((change) => change.at > modifiedAt);
  if (pending.length === 0) return null;
  const marks = new Set([...html.matchAll(COMPONENT_REFS)].map((m) => m[1] ?? m[2] ?? ""));
  const reads = new Set([...html.matchAll(TOKEN_REFS)].map((m) => m[1]!));
  const components = unique(
    pending.filter((c) => c.kind === "component" && marks.has(c.name)).map((c) => c.name)
  );
  const tokens = unique(
    pending.filter((c) => c.kind === "token" && reads.has(c.name)).map((c) => c.name)
  );
  return components.length + tokens.length > 0 ? { components, tokens } : null;
}

/** `pageDrift` of the page file at `abs`, read within a bound; null when it is current or unreadable. */
export function pageFileDrift(
  abs: string,
  modifiedAt: number,
  changes: readonly SystemChange[]
): SystemDrift | null {
  if (!changes.some((change) => change.at > modifiedAt)) return null;
  try {
    const fd = openSync(abs, "r");
    try {
      const buffer = Buffer.alloc(MAX_PAGE_SCAN_BYTES);
      const read = readSync(fd, buffer, 0, MAX_PAGE_SCAN_BYTES, 0);
      return pageDrift(buffer.subarray(0, read).toString("utf8"), modifiedAt, changes);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    noteSuppressedError("design-system-drift.page", error, "probe");
    return null;
  }
}
