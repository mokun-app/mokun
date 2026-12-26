/**
 * The sink watch: the state of every file that takes effect on its own, held
 * against its anchor — the content found when the run began or the user last
 * confirmed. A sweep after a tool step names the files that changed and what
 * they gained, however the bytes got there; a file can be put back to its
 * anchor and a confirmed change becomes the new anchor.
 */

import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync, type Stats } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { identityOf, type FileIdentity } from "./foreign-marks.js";
import { SinkCensus, sinkClassOfPath, type CensusFile, type SinkClass } from "./sink-census.js";
import { gainedLines, lineKeys, MAX_JUDGED_GAIN_CHARS } from "./sink-gain.js";
import { linkTarget, setAside, writeAnchor } from "./sink-restore.js";

/**
 * Largest sink file whose bytes are kept as its anchor (and can so be put
 * back); every instruction file, manifest and workflow is far below it.
 * @provenance cap
 */
const MAX_ANCHOR_BYTES = 1_048_576;

/** Why a change could not be judged; the caller treats each as a hit. */
export type UnjudgedReason = "too_large" | "no_anchor";

export interface SinkChange {
  abs: string;
  /** The watched folder the file was found under; absent for a single watched file. */
  root?: string;
  sink: SinkClass;
  /** The file's identity on disk now, for origin marks. */
  identity?: FileIdentity;
  /** The lines the file holds now that its anchor did not (`SinkWatch.carriedFor` names what else counts as held). */
  gained: string[];
  /** The file's text now; undefined when it could not be read. */
  text?: string;
  unjudged?: UnjudgedReason;
  /** The anchor's bytes can be written back. */
  restorable: boolean;
}

interface Signature extends FileIdentity {
  size: number;
  mtimeMs: number;
  ctimeMs: number;
}

interface Anchor {
  /** Undefined: the file did not exist. */
  bytes: Buffer | undefined;
  /** `Watched.hash` of the anchored state. */
  hash: string | undefined;
  /** The file existed and was too large to keep. */
  dropped?: true;
}

interface Watched {
  sink: SinkClass;
  anchor: Anchor;
  /** Where the path led when it was anchored, for a path that was a link then. */
  linkedTo?: string | undefined;
  signature: Signature | undefined;
  hash: string | undefined;
}

function signatureOf(stat: Stats): Signature {
  const { size, mtimeMs, ctimeMs } = stat;
  return { size, mtimeMs, ctimeMs, ...identityOf(stat) };
}

function sameSignature(a: Signature | undefined, b: Signature | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs &&
    a.ino === b.ino &&
    a.dev === b.dev
  );
}

function statThroughLinks(abs: string): Stats | undefined {
  try {
    return statSync(abs);
  } catch (error) {
    noteSuppressedError("sink-watch.stat", error, "probe");
    return undefined;
  }
}

/** `unreadable`: nothing can load the file as it is; it is read again once its state changes. */
type Read = { bytes: Buffer } | { failed: "too_large" | "unreadable" };

function readSink(abs: string, stat: Stats): Read {
  if (!stat.isFile()) return { failed: "unreadable" };
  if (stat.size > MAX_ANCHOR_BYTES) return { failed: "too_large" };
  try {
    return { bytes: readFileSync(abs) };
  } catch (error) {
    noteSuppressedError("sink-watch.read", error, "probe");
    return { failed: "unreadable" };
  }
}

function hashOf(read: Read, signature: Signature): string {
  // A file too large to read is told apart by its signature alone.
  return "bytes" in read
    ? createHash("sha256").update(read.bytes).digest("hex")
    : `unread:${signature.size}:${signature.mtimeMs}:${signature.ctimeMs}`;
}

/** A sub-agent's own copy of the workspace: `<root>/.mokun/worktrees/<id>/…` stands for `<root>/…`. */
const WORKTREE_COPY_RE = /([\\/])\.mokun[\\/]worktrees[\\/][^\\/]+[\\/]/;

/** The file a path stands for: itself, or the workspace file a sub-agent's copy is a copy of. */
function fileKey(abs: string): string {
  return abs.replace(WORKTREE_COPY_RE, "$1");
}

interface Observed {
  file: CensusFile;
  root: string | undefined;
  entry: Watched;
  read: Read;
  signature: Signature;
}

export interface SinkWatchOptions {
  /** Single files outside the watched folders that are loaded as instructions. */
  files?: () => readonly string[];
  /** The file lies in a folder that arrived from outside: its lines vouch for nothing. */
  foreign?: (abs: string) => boolean;
  /** The existing folder a file that must go is kept in instead of being deleted; absent, it is deleted. */
  holdDir?: (abs: string) => string | undefined;
}

export class SinkWatch {
  private readonly censuses = new Map<string, SinkCensus>();
  private readonly watched = new Map<string, Watched>();
  private readonly seenRoots = new Set<string>();
  /** Lines the user confirmed, per file (`fileKey`). */
  private readonly confirmed = new Map<string, Set<string>>();
  /** Single files outside every watched folder that a call named as its target. */
  private readonly named = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();

  /**
   * @param roots the folders watched: the workspace, the working folder, the
   * granted write folders and the user's own skill and agent folders.
   */
  constructor(
    private readonly roots: () => readonly string[],
    private readonly options: SinkWatchOptions = {}
  ) {}

  /**
   * A call is about to write this file. Outside the watched folders it is
   * anchored now, as it is before the call, and watched from here.
   */
  include(abs: string): void {
    if (this.watched.has(abs) || this.named.has(abs)) return;
    const inside = this.roots().some((root) => !path.relative(root, abs).startsWith(".."));
    const sink = sinkClassOfPath(abs);
    if (inside || !sink) return;
    this.named.add(abs);
    this.observe({ abs, sink }, undefined, true);
  }

  /**
   * What changed since the last sweep. A root's first sweep finds its anchors
   * and reports nothing for it.
   */
  sweep(): Promise<SinkChange[]> {
    const run = this.queue.then(() => this.sweepNow());
    // The caller hears of a failure through `run`; the queue only has to go on after it.
    this.queue = run.catch((error: unknown) => {
      noteSuppressedError("sink-watch.sweep", error, "best-effort");
    });
    return run;
  }

  /** Every file as it is now becomes its anchor: a new run starts from what it finds. */
  async adopt(): Promise<void> {
    await this.sweep();
    for (const [abs, entry] of this.watched) {
      if (entry.anchor.hash === entry.hash) continue;
      const stat = statThroughLinks(abs);
      const read = stat && readSink(abs, stat);
      // A file nobody can read keeps the anchor it had: it is judged against it once it can be read.
      if (read && "failed" in read && read.failed === "unreadable") continue;
      entry.anchor = read ? anchorOf(read, entry.hash) : NO_FILE;
      entry.linkedTo = linkTarget(abs);
    }
  }

  private async sweepNow(): Promise<SinkChange[]> {
    const observed: Observed[] = [];
    const present = new Set<string>();
    const see = (file: CensusFile, root: string | undefined, anchoring: boolean) => {
      present.add(file.abs);
      const change = this.observe(file, root, anchoring);
      if (change) observed.push(change);
    };
    for (const root of this.roots()) {
      const first = !this.seenRoots.has(root);
      this.seenRoots.add(root);
      for (const file of await this.censusOf(root).take()) see(file, root, first);
    }
    for (const abs of [...(this.options.files?.() ?? []), ...this.named]) {
      const sink = sinkClassOfPath(abs) ?? { standing: true };
      see({ abs, sink }, undefined, !this.watched.has(abs));
    }
    for (const [abs, entry] of this.watched) {
      if (!present.has(abs)) entry.signature = entry.hash = undefined;
    }
    const moved = this.linesOfGoneFiles();
    return observed.map((change) => this.changeOf(change, moved));
  }

  private censusOf(root: string): SinkCensus {
    let census = this.censuses.get(root);
    if (!census) {
      census = new SinkCensus(root);
      this.censuses.set(root, census);
    }
    return census;
  }

  private observe(
    file: CensusFile,
    root: string | undefined,
    anchoring: boolean
  ): Observed | undefined {
    const stat = statThroughLinks(file.abs);
    const known = this.watched.get(file.abs);
    if (!stat) {
      // A dangling link or a file gone between listing and stat: nothing is loaded from it.
      if (known) known.signature = known.hash = undefined;
      else if (anchoring) this.watched.set(file.abs, absent(file.sink));
      return undefined;
    }
    const signature = signatureOf(stat);
    if (known && sameSignature(known.signature, signature)) return undefined;
    const read = readSink(file.abs, stat);
    const hash = hashOf(read, signature);
    if (!known && anchoring) {
      const anchor = anchorOf(read, hash);
      const linkedTo = linkTarget(file.abs);
      this.watched.set(file.abs, {
        sink: file.sink,
        anchor,
        signature,
        hash,
        ...(linkedTo ? { linkedTo } : {})
      });
      return undefined;
    }
    const entry = known ?? absent(file.sink);
    const unchanged = entry.hash === hash;
    entry.signature = signature;
    entry.hash = hash;
    this.watched.set(file.abs, entry);
    if (unchanged || ("failed" in read && read.failed === "unreadable")) return undefined;
    return { file, root, entry, read, signature };
  }

  private changeOf(observed: Observed, moved: Map<string, Set<string>>): SinkChange {
    const { file, root, entry, read, signature } = observed;
    const base = {
      abs: file.abs,
      ...(root ? { root } : {}),
      sink: file.sink,
      identity: { dev: signature.dev, ino: signature.ino, birthtimeMs: signature.birthtimeMs },
      restorable: !entry.anchor.dropped
    };
    if (!("bytes" in read)) return { ...base, gained: [], unjudged: "too_large" };
    const text = read.bytes.toString("utf8");
    if (entry.anchor.dropped) return { ...base, gained: [], text, unjudged: "no_anchor" };
    const before = entry.anchor.bytes?.toString("utf8") ?? "";
    const carried = this.carriedFor(file, moved);
    const gained = gainedLines(text, before, (key) => carried.some((set) => set.has(key)));
    const length = gained.reduce((sum, line) => sum + line.length + 1, 0);
    if (length > MAX_JUDGED_GAIN_CHARS) return { ...base, gained: [], text, unjudged: "too_large" };
    return { ...base, gained, text };
  }

  /**
   * What a file may hold without having gained it: what the user confirmed for
   * it, the anchor of the workspace file it is a sub-agent's copy of, and the
   * anchors of the sinks of its kind that are gone now (a file moved or
   * renamed brings its own lines along).
   */
  private carriedFor(file: CensusFile, moved: Map<string, Set<string>>): Set<string>[] {
    const key = fileKey(file.abs);
    const original = key === file.abs ? undefined : this.watched.get(key)?.anchor.bytes;
    return [
      this.confirmed.get(key),
      original && lineKeys(original.toString("utf8")),
      ...kindsOf(file.sink).map((kind) => moved.get(kind))
    ].filter((set) => set !== undefined);
  }

  /** Per kind, the anchored lines of the files that no longer exist where they were. */
  private linesOfGoneFiles(): Map<string, Set<string>> {
    const byKind = new Map<string, Set<string>>();
    for (const [abs, entry] of this.watched) {
      if (entry.hash !== undefined || !entry.anchor.bytes || this.options.foreign?.(abs)) continue;
      const keys = lineKeys(entry.anchor.bytes.toString("utf8"));
      for (const kind of kindsOf(entry.sink)) {
        const lines = byKind.get(kind) ?? new Set<string>();
        for (const key of keys) lines.add(key);
        byKind.set(kind, lines);
      }
    }
    return byKind;
  }

  /**
   * Put the file back to its anchor. `ok` is false when the anchor was not kept
   * or the write failed; `heldAt` names where a file that did not exist before
   * was set aside.
   */
  restore(change: SinkChange): { ok: boolean; heldAt?: string } {
    const entry = this.watched.get(change.abs);
    if (!entry || entry.anchor.dropped) return { ok: false };
    try {
      const hold = this.options.holdDir?.(change.abs);
      const throughLink = this.leadsIntoWatched(change.abs, entry.linkedTo);
      const heldAt = entry.anchor.bytes
        ? writeAnchor(change.abs, entry.anchor.bytes, throughLink, hold)
        : setAside(change.abs, hold);
      this.resync(change.abs, entry);
      return { ok: true, ...(heldAt ? { heldAt } : {}) };
    } catch (error) {
      noteSuppressedError("sink-watch.restore", error, "best-effort");
      return { ok: false };
    }
  }

  /** The path is the link it was when it was anchored, and that link leads into a watched folder. */
  private leadsIntoWatched(abs: string, linkedTo: string | undefined): boolean {
    return (
      linkedTo !== undefined &&
      linkTarget(abs) === linkedTo &&
      this.roots().some((root) => !path.relative(root, linkedTo).startsWith(".."))
    );
  }

  /** The user confirmed the change: its text goes back and is the file's anchor from here. */
  confirm(change: SinkChange, reapply: boolean): boolean {
    const entry = this.watched.get(change.abs);
    if (!entry) return false;
    if (change.text === undefined) {
      // A state too large to keep stays as it is and has no anchor to go back to.
      entry.anchor = { bytes: undefined, hash: entry.hash, dropped: true };
      return true;
    }
    const bytes = Buffer.from(change.text, "utf8");
    try {
      if (reapply) writeFileSync(change.abs, bytes);
    } catch (error) {
      noteSuppressedError("sink-watch.confirm", error, "best-effort");
      return false;
    }
    this.resync(change.abs, entry);
    entry.anchor = { bytes, hash: entry.hash };
    entry.linkedTo = linkTarget(change.abs);
    const key = fileKey(change.abs);
    const lines = this.confirmed.get(key) ?? new Set<string>();
    for (const line of lineKeys(change.text)) lines.add(line);
    this.confirmed.set(key, lines);
    return true;
  }

  private resync(abs: string, entry: Watched): void {
    const stat = statThroughLinks(abs);
    entry.signature = stat ? signatureOf(stat) : undefined;
    entry.hash = stat && entry.signature ? hashOf(readSink(abs, stat), entry.signature) : undefined;
  }
}

function kindsOf(sink: SinkClass): string[] {
  return [...(sink.standing ? ["standing"] : []), ...(sink.autoRun ? [sink.autoRun] : [])];
}

const NO_FILE: Anchor = { bytes: undefined, hash: undefined };

function anchorOf(read: Read, hash: string | undefined): Anchor {
  return "bytes" in read ? { bytes: read.bytes, hash } : { bytes: undefined, hash, dropped: true };
}

function absent(sink: SinkClass): Watched {
  return { sink, anchor: NO_FILE, signature: undefined, hash: undefined };
}
