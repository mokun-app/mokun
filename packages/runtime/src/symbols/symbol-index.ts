import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { HARNESS_FILE_MAX_BYTES } from "../tools/workspace-write/harness-fs.js";
import { projectStatePath, readProjectStateText } from "../project-state/project-state-dir.js";
import { DEFAULT_SCAN_IGNORED_DIRS, findWorkspaceFiles } from "../tools/workspace-scan-utils.js";
import { fitIndexToByteCap } from "./index-persist-cap.js";
import type { Tree } from "web-tree-sitter";
import {
  isSupportedSymbolExtension,
  loadRequiredLanguageParsers,
  type LanguageParserMap
} from "./language-parser.js";
import type { FileIndexEntry, SymbolLocation } from "./types.js";
import { writeFileAtomicAsync } from "../utils/atomic-write.js";
import { LruMap } from "../utils/lru-map.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const INDEX_DIR = "symbol-index";
const INDEX_FILE = "index.json";
const MAX_FILE_SIZE = 1024 * 1024; // @provenance cap
/**
 * Files one scan indexes at most.
 * @provenance cap
 */
const MAX_INDEXED_FILES = 100_000;
/**
 * Edits within this window share one index write.
 * @provenance design
 */
const SAVE_DEBOUNCE_MS = 2000;

/** Build output and scratch directories: only the workspace's own top level, since `src/build/` is source. */
const TOP_LEVEL_EXCLUDED_DIRS = new Set([
  "out",
  "dist",
  "build",
  "target",
  "bin",
  "obj",
  "coverage",
  "tmp",
  "temp",
  "vendor",
  "generated",
  "artifacts"
]);

/** Dependency, VCS and tool-state directories hold no project source at any depth. */
const EXCLUDED_DIRS_AT_ANY_DEPTH = new Set([
  ...[...DEFAULT_SCAN_IGNORED_DIRS].filter((name) => !TOP_LEVEL_EXCLUDED_DIRS.has(name)),
  "__pycache__",
  "venv"
]);

const EXCLUDED_FILES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "composer.lock",
  "Gemfile.lock",
  "Cargo.lock",
  "go.sum"
]);

/**
 * `MyClass.handleClick`, `Mod::run` and `pkg.Type.method` name a member by its
 * owner; the index stores identifiers, so every lookup reduces such a name to
 * its leaf. The index keeps no owner per symbol, so the owner cannot narrow
 * the hits here (SCIP symbols do carry it, see `scip-index.ts`).
 */
export function splitQualifiedSymbol(symbol: string): { leaf: string; owner?: string } {
  const parts = symbol
    .split(/::|\./)
    .map((part) => part.trim())
    .filter(Boolean);
  const leaf = parts.pop();
  if (leaf === undefined) return { leaf: symbol.trim() };
  const owner = parts.pop();
  return owner === undefined ? { leaf } : { leaf, owner };
}

interface PersistentIndex {
  version: number;
  files: Record<string, FileIndexEntry>;
}

type IndexedSymbol = FileIndexEntry["symbols"][number];

class SymbolIndexStore {
  private projectRoot = "";
  private files = new Map<string, FileIndexEntry>();
  /** name -> symbols per file; `getSymbols` reads it instead of scanning every file. */
  private byName = new Map<string, Map<string, IndexedSymbol[]>>();
  /** Insertion rank of each file in `files`, so name lookups keep the file order. */
  private fileOrder = new Map<string, number>();
  private nextOrder = 0;
  private dirty = false;
  private saveTimer: NodeJS.Timeout | null = null;
  private writing: Promise<void> | null = null;
  /** The running scan; a lookup that finds nothing waits for it. */
  private scan: Promise<void> | null = null;
  /** When each file was last changed through `updateFile` / `removeFile`, in calls. */
  private lastChange = new Map<string, number>();
  private changes = 0;
  private warnedOversize = false;
  private starting: Promise<void> | null = null;

  /** Single-flight: concurrent callers share one load and one background scan. */
  initialize(projectRoot: string): Promise<void> {
    if (this.starting) return this.starting;
    this.projectRoot = projectRoot;
    this.files.clear();
    this.byName.clear();
    this.fileOrder.clear();
    this.lastChange.clear();
    this.loadFromDisk();
    this.starting = Promise.resolve().then(() => {
      this.scan = this.runBackgroundScan();
    });
    return this.starting;
  }

  /** True while the first scan of the workspace is still running. */
  isWarming(): boolean {
    return this.scan !== null;
  }

  /** Resolves when the running scan (if any) has finished. */
  async whenScanned(): Promise<void> {
    await this.scan;
  }

  /**
   * Re-reads the files under `scopes` that changed, appeared or vanished since
   * they were indexed: an editor, git or the shell writes without telling the
   * index.
   */
  async refresh(scopes: readonly string[]): Promise<void> {
    if (!this.starting) return;
    await this.starting;
    await this.scan;
    const roots = scopes.map((scope) => path.resolve(this.projectRoot, scope));
    await this.scanWorkspace((relPath) => {
      const absolute = path.join(this.projectRoot, relPath);
      return roots.some((root) => absolute === root || absolute.startsWith(root + path.sep));
    });
  }

  private indexPath(): string {
    return path.join(projectStatePath(this.projectRoot, INDEX_DIR), INDEX_FILE);
  }

  private loadFromDisk(): void {
    try {
      const raw = readProjectStateText(
        this.projectRoot,
        path.join(INDEX_DIR, INDEX_FILE),
        HARNESS_FILE_MAX_BYTES
      );
      if (raw === null) return;
      const parsed = JSON.parse(raw) as PersistentIndex;
      if (parsed.version === 1 && parsed.files) {
        for (const [relPath, entry] of Object.entries(parsed.files)) {
          this.setEntry(relPath, entry);
        }
      }
    } catch (error) {
      // no index yet
      noteSuppressedError("symbol-index.loadFromDisk", error, "probe");
    }
  }

  private setEntry(relPath: string, entry: FileIndexEntry): void {
    const previous = this.files.get(relPath);
    if (previous) this.unindexNames(relPath, previous);
    else this.fileOrder.set(relPath, this.nextOrder++);
    this.files.set(relPath, entry);
    const grouped = new Map<string, IndexedSymbol[]>();
    for (const sym of entry.symbols) {
      const list = grouped.get(sym.n);
      if (list) list.push(sym);
      else grouped.set(sym.n, [sym]);
    }
    for (const [name, syms] of grouped) {
      let perFile = this.byName.get(name);
      if (!perFile) this.byName.set(name, (perFile = new Map<string, IndexedSymbol[]>()));
      perFile.set(relPath, syms);
    }
  }

  /**
   * Registers a change of one file. The returned check says whether it is still
   * the newest one: reading and parsing take time, and an answer about an older
   * state must not replace a newer one.
   */
  private beginChange(relPath: string): () => boolean {
    const change = ++this.changes;
    this.lastChange.set(relPath, change);
    return () => this.lastChange.get(relPath) === change;
  }

  private deleteEntry(relPath: string): boolean {
    const previous = this.files.get(relPath);
    if (!previous) return false;
    this.unindexNames(relPath, previous);
    this.files.delete(relPath);
    this.fileOrder.delete(relPath);
    return true;
  }

  private unindexNames(relPath: string, entry: FileIndexEntry): void {
    for (const sym of entry.symbols) {
      const perFile = this.byName.get(sym.n);
      if (!perFile) continue;
      perFile.delete(relPath);
      if (perFile.size === 0) this.byName.delete(sym.n);
    }
  }

  /** Coalesces the index write: one write per window, however many files changed. */
  private markDirty(): void {
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flush();
    }, SAVE_DEBOUNCE_MS);
    this.saveTimer.unref();
    ensureExitFlush();
  }

  /** Writes pending changes now and resolves once the index file is current. */
  async flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    for (;;) {
      if (this.writing) {
        await this.writing;
        continue;
      }
      if (!this.dirty) return;
      this.dirty = false;
      this.writing = this.writeIndex().finally(() => {
        this.writing = null;
      });
    }
  }

  private async writeIndex(): Promise<void> {
    try {
      // A removed workspace is not resurrected just to hold its cache.
      await stat(this.projectRoot);
      const { files, dropped } = fitIndexToByteCap(this.files, HARNESS_FILE_MAX_BYTES);
      if (dropped.length > 0 && !this.warnedOversize) {
        this.warnedOversize = true;
        noteSuppressedError(
          "symbol-index.persist-cap",
          new Error(
            `${dropped.length} largest files are not persisted: index exceeds the read cap`
          ),
          "best-effort"
        );
      }
      const payload: PersistentIndex = { version: 1, files };
      await writeFileAtomicAsync(this.indexPath(), JSON.stringify(payload), { durable: false });
    } catch (error) {
      // persistence is best-effort
      noteSuppressedError("symbol-index.saveToDisk", error);
    }
  }

  private shouldIndexFile(relPath: string): boolean {
    const parts = relPath.split(path.sep);
    for (const [index, part] of parts.entries()) {
      if (EXCLUDED_DIRS_AT_ANY_DEPTH.has(part)) return false;
      const isDirectory = index < parts.length - 1;
      if (isDirectory && index === 0 && TOP_LEVEL_EXCLUDED_DIRS.has(part)) return false;
      if (part.startsWith(".")) return false;
    }
    const fileName = path.basename(relPath);
    if (EXCLUDED_FILES.has(fileName)) return false;
    const ext = path.extname(relPath).toLowerCase().slice(1);
    return isSupportedSymbolExtension(ext);
  }

  private async runBackgroundScan(): Promise<void> {
    try {
      await this.scanWorkspace();
    } catch (error) {
      noteSuppressedError("symbol-index.runBackgroundScan", error, "best-effort");
    } finally {
      this.scan = null;
    }
  }

  private async scanWorkspace(inScope: (relPath: string) => boolean = () => true): Promise<void> {
    const before = this.changes;
    // A file changed since the scan began is newer in the index than what the scan knows of it.
    const changedMeanwhile = (relPath: string): boolean =>
      (this.lastChange.get(relPath) ?? 0) > before;
    const discovered = await findWorkspaceFiles({
      workspaceRoot: this.projectRoot,
      limit: MAX_INDEXED_FILES,
      filePattern: /./,
      ignoredDirs: EXCLUDED_DIRS_AT_ANY_DEPTH,
      accept: (rel) => {
        const relPath = rel.split("/").join(path.sep);
        return inScope(relPath) && this.shouldIndexFile(relPath);
      }
    });
    let languageParsers: LanguageParserMap = {};
    let changed = false;
    const present = new Set<string>();

    for (const found of discovered) {
      const relPath = found.split("/").join(path.sep);
      const absolutePath = path.join(this.projectRoot, relPath);
      try {
        const stats = await stat(absolutePath);
        if (!stats.isFile()) continue;
        present.add(relPath);
        const existing = this.files.get(relPath);
        const mtimeSecs = existing ? Math.floor(existing.mtime / 1000) : 0;
        const currentMtimeSecs = Math.floor(stats.mtimeMs / 1000);
        if (!existing || mtimeSecs !== currentMtimeSecs || existing.size !== stats.size) {
          const ext = path.extname(absolutePath).toLowerCase().slice(1);
          if (!(ext in languageParsers)) {
            languageParsers = {
              ...languageParsers,
              ...(await loadRequiredLanguageParsers([absolutePath]))
            };
          }
          const entry = await indexFile(absolutePath, languageParsers);
          if (changedMeanwhile(relPath)) continue;
          if (entry) {
            this.setEntry(relPath, entry);
            changed = true;
          } else if (this.deleteEntry(relPath)) {
            changed = true;
          }
        }
      } catch (error) {
        // skip unreadable paths
        noteSuppressedError("symbol-index.runBackgroundScan", error, "probe");
      }
    }

    // Entries of files the scan no longer sees (ignored, vendored, deleted) leave the index.
    for (const relPath of [...this.files.keys()]) {
      if (!inScope(relPath) || present.has(relPath) || changedMeanwhile(relPath)) continue;
      if (this.deleteEntry(relPath)) changed = true;
    }

    if (changed) this.markDirty();
  }

  getSymbols(name: string, type?: "definition" | "reference", limit = 500): SymbolLocation[] {
    const results: SymbolLocation[] = [];
    const perFile = this.byName.get(splitQualifiedSymbol(name).leaf);
    if (!perFile) return results;
    const ordered = [...perFile].sort(
      (a, b) => (this.fileOrder.get(a[0]) ?? 0) - (this.fileOrder.get(b[0]) ?? 0)
    );
    for (const [relPath, syms] of ordered) {
      for (const sym of syms) {
        const symType = sym.t === "d" ? "definition" : "reference";
        if (type && symType !== type) continue;
        results.push({
          path: path.resolve(this.projectRoot, relPath),
          startLine: sym.r[0],
          startColumn: sym.r[1],
          endLine: sym.r[2],
          endColumn: sym.r[3],
          type: symType,
          ...(sym.k ? { kind: sym.k } : {})
        });
        if (results.length >= limit) return results;
      }
    }
    return results;
  }

  async updateFile(absolutePath: string): Promise<void> {
    if (!this.projectRoot) return;
    const relPath = path.relative(this.projectRoot, absolutePath);
    if (!this.shouldIndexFile(relPath)) return;
    const isNewest = this.beginChange(relPath);
    try {
      const languageParsers = await loadRequiredLanguageParsers([absolutePath]);
      const entry = await indexFile(absolutePath, languageParsers);
      if (!isNewest()) return;
      if (entry) {
        this.setEntry(relPath, entry);
        this.markDirty();
      } else if (this.deleteEntry(relPath)) {
        this.markDirty();
      }
    } catch (error) {
      noteSuppressedError("symbol-index.updateFile", error);
    }
  }

  removeFile(absolutePath: string): void {
    if (!this.projectRoot) return;
    const relPath = path.relative(this.projectRoot, absolutePath);
    this.beginChange(relPath);
    if (this.deleteEntry(relPath)) this.markDirty();
  }
}

async function indexFile(
  absolutePath: string,
  languageParsers: LanguageParserMap
): Promise<FileIndexEntry | null> {
  try {
    const stats = await stat(absolutePath);
    if (stats.size > MAX_FILE_SIZE) return null;

    const fileContent = await readFile(absolutePath, "utf8");
    const ext = path.extname(absolutePath).toLowerCase().slice(1);
    const { parser, query } = languageParsers[ext] || {};
    if (!parser || !query) return null;

    let tree: Tree | null = null;
    try {
      tree = parser.parse(fileContent);
      if (!tree?.rootNode) return null;

      const symbols: FileIndexEntry["symbols"] = [];
      for (const capture of query.captures(tree.rootNode)) {
        const { node, name } = capture;
        if (name === "name.reference" || name.includes("name.definition")) {
          symbols.push({
            n: fileContent.slice(node.startIndex, node.endIndex),
            t: name.includes("name.definition") ? "d" : "r",
            ...(name.split(".").pop() ? { k: name.split(".").pop()! } : {}),
            r: [
              node.startPosition.row,
              node.startPosition.column,
              node.endPosition.row,
              node.endPosition.column
            ]
          });
        }
      }

      return { mtime: stats.mtimeMs, size: stats.size, symbols };
    } finally {
      tree?.delete();
    }
  } catch (error) {
    noteSuppressedError("symbol-index.indexFile", error, "probe");
    return null;
  }
}

/**
 * Roots whose symbol index stays in memory (one store holds up to a whole
 * checkout's symbols): the runtime's project plus the session worktrees and
 * granted folders worked in since. A dropped root is flushed first and loads
 * again from disk at its next `initializeSymbolIndex`.
 * @provenance cap
 */
export const MAX_RESIDENT_SYMBOL_INDEXES = 16;

const storesByRoot = new LruMap<string, SymbolIndexStore>(
  MAX_RESIDENT_SYMBOL_INDEXES,
  (_, store) => {
    void store.flush();
  }
);
let exitFlushArmed = false;

/** An unref'd debounce timer must not lose the last edits when the process drains. */
function ensureExitFlush(): void {
  if (exitFlushArmed) return;
  exitFlushArmed = true;
  process.on("beforeExit", () => {
    void flushSymbolIndexes();
  });
}

/** Persist every store's pending changes (shutdown, tests). */
export async function flushSymbolIndexes(): Promise<void> {
  await Promise.all([...storesByRoot.values()].map((store) => store.flush()));
}

export function getSymbolIndexStore(projectRoot: string): SymbolIndexStore {
  const resolved = path.resolve(projectRoot);
  let store = storesByRoot.get(resolved);
  if (!store) {
    store = new SymbolIndexStore();
    storesByRoot.set(resolved, store);
  }
  return store;
}

export async function initializeSymbolIndex(projectRoot: string): Promise<void> {
  const store = getSymbolIndexStore(projectRoot);
  await store.initialize(projectRoot);
}

export function getIndexedSymbols(
  projectRoot: string,
  name: string,
  type?: "definition" | "reference",
  limit?: number
): SymbolLocation[] {
  return getSymbolIndexStore(projectRoot).getSymbols(name, type, limit);
}

/**
 * Like {@link getIndexedSymbols}, but a lookup that finds nothing while the
 * workspace scan still runs waits for it: an empty answer from a half-built
 * index reads as "no such symbol".
 */
export async function getIndexedSymbolsWhenScanned(
  projectRoot: string,
  name: string,
  type?: "definition" | "reference",
  limit?: number
): Promise<SymbolLocation[]> {
  const store = getSymbolIndexStore(projectRoot);
  const hits = store.getSymbols(name, type, limit);
  if (hits.length > 0 || !store.isWarming()) return hits;
  await store.whenScanned();
  return store.getSymbols(name, type, limit);
}

/** Bring the index of the files under `scopes` up to what is on disk. */
export async function refreshSymbolIndex(
  projectRoot: string,
  scopes: readonly string[]
): Promise<void> {
  await getSymbolIndexStore(projectRoot).refresh(scopes);
}

export async function reindexSymbolFile(projectRoot: string, absolutePath: string): Promise<void> {
  await getSymbolIndexStore(projectRoot).updateFile(absolutePath);
}
