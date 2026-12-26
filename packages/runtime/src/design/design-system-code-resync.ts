import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import type { Toolchain } from "./code-components/bundle.js";
import type { RenderInput, RenderedComponent } from "./code-components/render.js";
import {
  GONE,
  hashFile,
  inputFiles,
  inputsDigest,
  recordedDigest
} from "./code-components/inputs.js";
import { readCodeTokens, readSheets } from "./code-components/tokens.js";
import { isRenderedEntry } from "./design-system-code-components.js";
import { codeAndNativeComponentFiles } from "./design-system-code-and-native.js";
import { PROJECT_DESIGN_SYSTEM_DIR, PROJECT_DESIGN_SYSTEM_FILE } from "./design-pack.js";
import { COMPONENTS_FILE, readComponentIndex } from "./design-system-components.js";
import { parseDesignTokensCss } from "./design-system-tokens.js";
import { topLevelStylesheets } from "./project-design-system-files.js";

/**
 * A design's code components kept in step with the codebase they came from:
 * the components of its `design-system/components.json` that name a source
 * file (`ComponentEntry.source`) are checked against the content of that file
 * and of every file they were built from (`ComponentEntry.inputs`: the
 * modules and stylesheets it imports), and the ones where one changed are
 * rebuilt one by one with the same reader as
 * the import (`design-system-code-components.ts` `resync`) into the design's
 * own `design-system/components/` — the codebase itself is only read. A
 * rendered snippet is never replaced by a described one: with no bundler or
 * browser the component stays pending and the old snippet stays in place.
 */

export interface CodeResyncInput {
  /** `<design>/design-system/`. */
  systemDir: string;
  /** Folders the design reads; the one that holds the components' sources is the codebase. */
  roots: readonly string[];
  /** Hash of each component's source when it was last built or flagged (`SystemSyncState.components`). */
  hashes: Readonly<Record<string, string>>;
  /** Components flagged earlier and not rebuilt yet. */
  pending: readonly string[];
  /** Rebuild these whatever their source hash says (a system copy put the workspace's snippets back). */
  force?: readonly string[];
  /** Components rebuilt per run; the rest stay pending. */
  limit: number;
  /** Read the codebase's stylesheets again and refresh `tokens.json` when the design has one. */
  refreshTokens?: boolean;
  toolchain?: Toolchain | null;
  render?: (input: RenderInput) => Promise<Map<string, RenderedComponent> | null>;
}

export interface CodeResync {
  /** Components whose source changed since they were last built or flagged. */
  changed: string[];
  rebuilt: string[];
  /** Changed or pending and not rebuilt: over the limit, or only a described snippet was possible. */
  pending: string[];
  hashes: Record<string, string>;
  /** Tokens (names without the dashes) whose value changed in `tokens.json`. */
  tokens: string[];
}

/**
 * Files a system source hash reads; a folder larger than this is a different kind of folder (the copy refuses it too).
 * @provenance cap
 */
const MAX_HASHED_FILES = 5_000;

/** Hash of a codebase's design system (`DESIGN.md` and everything under `design-system/`): changes exactly when a copy of it would. */
export function designSystemSourceHash(root: string): string {
  const hash = createHash("sha256");
  let files = 0;
  const feed = (rel: string, file: string): void => {
    const bytes = hashFile(file);
    hash.update(`${rel}\0${bytes ?? GONE}\0`);
  };
  const walk = (dir: string, rel: string): void => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("design-system-code-resync.walk", error, "probe");
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (files >= MAX_HASHED_FILES) return;
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), child);
      else if (entry.isFile()) {
        files += 1;
        feed(child, path.join(dir, entry.name));
      }
    }
  };
  feed(PROJECT_DESIGN_SYSTEM_FILE, path.join(root, PROJECT_DESIGN_SYSTEM_FILE));
  walk(path.join(root, PROJECT_DESIGN_SYSTEM_DIR), PROJECT_DESIGN_SYSTEM_DIR);
  return hash.digest("hex").slice(0, 16);
}

const bare = (name: string): string => name.replace(/^--/, "");

/** Every custom property a design-system folder declares — its top-level stylesheets and its `tokens.json` — by name (without the dashes), each with the values it has. */
export function systemTokenValues(systemDir: string): Map<string, string> {
  const values = new Map<string, string[]>();
  const add = (name: string, value: string): void => {
    values.set(bare(name), [...(values.get(bare(name)) ?? []), value]);
  };
  for (const sheet of topLevelStylesheets(systemDir)) {
    try {
      for (const block of parseDesignTokensCss(readFileSync(path.join(systemDir, sheet), "utf8"))) {
        for (const [name, value] of block.vars) add(name, `${block.path.join(" ")}{${value}}`);
      }
    } catch (error) {
      noteSuppressedError("design-system-code-resync.sheet", error, "probe");
    }
  }
  try {
    const doc = asRecord(JSON.parse(readFileSync(path.join(systemDir, "tokens.json"), "utf8")));
    for (const family of Object.values(doc ?? {})) {
      const tokens = asRecord(family)?.tokens;
      for (const token of Array.isArray(tokens) ? tokens : []) {
        const record = asRecord(token);
        if (typeof record?.name === "string") add(record.name, JSON.stringify(record.value));
      }
    }
  } catch (error) {
    noteSuppressedError("design-system-code-resync.tokens", error, "probe");
  }
  return new Map([...values].map(([name, list]) => [name, list.join("|")]));
}

/** The tokens added, removed or given another value between two reads, sorted. */
export function changedTokens(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
): string[] {
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((name) => before.get(name) !== after.get(name))
    .sort();
}

/** `tokens.json` rewritten from the codebase's stylesheets when the design has one; the tokens whose value changed. */
async function refreshTokens(systemDir: string, root: string): Promise<string[]> {
  const file = path.join(systemDir, "tokens.json");
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return [];
  const tokens = readCodeTokens(await readSheets(root));
  if (!tokens) return [];
  const before = systemTokenValues(systemDir);
  writeFileAtomic(file, `${JSON.stringify(tokens.json, null, 2)}\n`);
  return changedTokens(before, systemTokenValues(systemDir));
}

/** The catalog's raw entries with `updated` merged over the ones it names (fields the importer does not know stay). */
function patchedCatalog(systemDir: string, updated: ReadonlyMap<string, unknown>): string | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(path.join(systemDir, COMPONENTS_FILE), "utf8"));
    if (!Array.isArray(raw)) return null;
    const merged = raw.map((item: unknown) => {
      const id = asRecord(item)?.id;
      const next = typeof id === "string" ? asRecord(updated.get(id)) : null;
      return next ? { ...asRecord(item), ...next } : item;
    });
    return `${JSON.stringify(merged, null, 2)}\n`;
  } catch (error) {
    noteSuppressedError("design-system-code-resync.catalog", error, "best-effort");
    return null;
  }
}

interface CodeSources {
  /** The folder the components' source files sit in. */
  root: string;
  entries: ReturnType<typeof readComponentIndex>;
  /** Digest of each entry's source and the files it was built from now (`inputsDigest`); `GONE` when its source is. */
  now: Map<string, string>;
  /** The same digest over the hashes the catalog recorded when the snippet was built, for the entries that recorded some. */
  built: Map<string, string>;
}

/** The design's code components and the codebase (one of `roots`) holding their sources; null when none resolves. */
function codeSources(systemDir: string, roots: readonly string[]): CodeSources | null {
  const entries = readComponentIndex(systemDir).filter((entry) => entry.source !== undefined);
  const fileOf = (root: string, source: string): string => path.join(root, ...source.split("/"));
  const root = roots.find((candidate) =>
    entries.some((entry) => hashFile(fileOf(candidate, entry.source!)) !== null)
  );
  if (!root) return null;
  return {
    root,
    entries,
    now: new Map(
      entries.map((entry) => [entry.id, inputsDigest(root, entry.source!, entry.inputs)])
    ),
    built: new Map(
      entries.flatMap((entry) => {
        const digest = recordedDigest(entry.source!, entry.inputs);
        return digest ? [[entry.id, digest] as const] : [];
      })
    )
  };
}

/** The source file of each code component in the design's catalog and the files it was built from (relative to its codebase): the files whose change makes a component stale. */
export function codeComponentSources(systemDir: string): string[] {
  return inputFiles(readComponentIndex(systemDir));
}

/** The hash of each catalog component's snippet file: what differs between two reads of a design's catalog is a component that changed. */
export function snippetHashes(systemDir: string): Record<string, string> {
  return Object.fromEntries(
    readComponentIndex(systemDir).map((entry) => [
      entry.id,
      hashFile(path.join(systemDir, ...entry.html.split("/"))) ?? GONE
    ])
  );
}

/**
 * The baseline a design takes when its catalog is copied from the codebase:
 * for each code component the digest of the files its snippet was built from
 * (the hashes the catalog recorded), else of its source as it is now. A
 * snippet built from files that have changed since is stale from the start.
 */
export function codeComponentHashes(
  systemDir: string,
  roots: readonly string[]
): Record<string, string> {
  const sources = codeSources(systemDir, roots);
  return Object.fromEntries([...(sources?.now ?? []), ...(sources?.built ?? [])]);
}

/**
 * Check the design's code components against their sources and rebuild the
 * changed ones (at most `limit`). A component with no baseline hash is
 * compared with the files its catalog entry says it was built from; one whose
 * entry records none takes its current digest without counting as changed.
 */
export async function resyncCodeComponents(input: CodeResyncInput): Promise<CodeResync> {
  const result: CodeResync = {
    changed: [],
    rebuilt: [],
    pending: [],
    hashes: { ...input.hashes },
    tokens: []
  };
  const sources = codeSources(input.systemDir, input.roots);
  if (!sources) return result;
  const { root, entries, now, built: recorded } = sources;
  const waiting = new Set(input.pending);
  const forced = new Set(input.force);
  const todo: string[] = [];
  for (const entry of entries) {
    const current = now.get(entry.id) ?? GONE;
    const before = input.hashes[entry.id] ?? recorded.get(entry.id);
    const differs = before !== undefined && before !== current;
    result.hashes[entry.id] = current;
    if (differs) result.changed.push(entry.id);
    if (current !== GONE && (differs || waiting.has(entry.id) || forced.has(entry.id))) {
      todo.push(entry.id);
    }
  }

  const rebuild = new Set(todo.slice(0, input.limit));
  const built = rebuild.size > 0 ? await rebuildInto(input, root, entries, rebuild) : null;
  result.rebuilt = built?.applied ?? [];
  // A rebuilt entry records the files it was built from now: its baseline is the digest over those.
  if (built) {
    for (const entry of readComponentIndex(input.systemDir)) {
      if (result.rebuilt.includes(entry.id)) {
        result.hashes[entry.id] = inputsDigest(root, entry.source!, entry.inputs);
      }
    }
  }
  result.pending = todo.filter((id) => !result.rebuilt.includes(id));
  if (input.refreshTokens) result.tokens = await refreshTokens(input.systemDir, root);
  return result;
}

/** The rebuilt snippets of `rebuild` written into the design; the ids that were written. */
async function rebuildInto(
  input: CodeResyncInput,
  root: string,
  entries: ReturnType<typeof readComponentIndex>,
  rebuild: ReadonlySet<string>
): Promise<{ applied: string[] }> {
  const out = await codeAndNativeComponentFiles({
    root,
    ...(input.toolchain !== undefined ? { toolchain: input.toolchain } : {}),
    ...(input.render ? { render: input.render } : {}),
    resync: { entries, rebuild }
  });
  if (!out) return { applied: [] };
  const before = new Map(entries.map((entry) => [entry.id, entry]));
  // A rendered snippet is replaced only by a rendered one.
  const fresh = out.index.filter((entry) => {
    const old = before.get(entry.id);
    return !old || !isRenderedEntry(old) || isRenderedEntry(entry);
  });
  for (const entry of fresh) {
    for (const rel of [entry.html, entry.picture, entry.readme]) {
      const bytes = rel ? out.files.get(rel) : undefined;
      if (rel && bytes) writeFileAtomic(path.join(input.systemDir, ...rel.split("/")), bytes);
    }
  }
  if (fresh.some(isRenderedEntry)) {
    for (const rel of ["components/bundle.js", "components/bundle.css", "components/bundle.d.ts"]) {
      const bytes = out.files.get(rel);
      if (bytes) writeFileAtomic(path.join(input.systemDir, ...rel.split("/")), bytes);
    }
  }
  const catalog = patchedCatalog(input.systemDir, new Map(fresh.map((entry) => [entry.id, entry])));
  if (catalog && fresh.length > 0) {
    writeFileAtomic(path.join(input.systemDir, COMPONENTS_FILE), catalog);
  }
  return { applied: fresh.map((entry) => entry.id) };
}
