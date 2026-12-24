/**
 * The downloads of Mokun's model folder. One model at a time; the others wait
 * in the order they were asked for. What is unfinished goes on by itself the
 * next time (`download-notes.ts`), except what the user paused.
 */

import { createHash } from "node:crypto";
import { copyFile, link, mkdir, readdir, rm, statfs } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  diskFailure,
  downloadFile,
  DownloadError,
  hashInto,
  PART_SUFFIX,
  sizeOf,
  type DownloadFailureCode,
  type DownloadOptions
} from "./download-file.js";
import { readNotes, writeNotes, type FolderNotes, type ModelDownload } from "./download-notes.js";
import { readGgufRepository, type GgufFile } from "./gguf-files.js";
import { hubFileUrl, isHubRepo, type HubFetch } from "./hub-library.js";
import { removeEmpty } from "./remove-model.js";

/** Left free on the drive, so the system and the engine's cache keep room.
 * @provenance design */
const RESERVE_BYTES = 2 * 1024 ** 3;
/** Progress is told this often.
 * @provenance design */
const TELL_MS = 500;
/** The remaining time is told from the speed over this long, so one stall does not make it jump.
 * @provenance design */
const PACE_MS = 20_000;
/** Before that it would be a guess.
 * @provenance design */
const LEAST_PACE_MS = 3_000;

export type DownloadPhase = "waiting" | "running" | "paused" | "failed";

export interface DownloadState {
  id: string;
  phase: DownloadPhase;
  bytes: number;
  totalBytes: number;
  /** While it runs, once its speed is known. */
  secondsLeft?: number;
  failure?: DownloadFailureCode;
  /** With `disk-full`: what is missing on the drive. */
  missingBytes?: number;
}

interface PacePoint {
  at: number;
  bytes: number;
}

/** Seconds until all has arrived at the speed of the given points; undefined while they say too little. */
export function remainingSeconds(
  pace: readonly PacePoint[],
  totalBytes: number
): number | undefined {
  const [first, last] = [pace[0], pace.at(-1)];
  if (!first || !last || last.at - first.at < LEAST_PACE_MS) return undefined;
  const arrived = last.bytes - first.bytes;
  if (arrived <= 0) return undefined;
  return Math.round(((totalBytes - last.bytes) * (last.at - first.at)) / arrived / 1000);
}

interface Entry {
  download: ModelDownload;
  state: DownloadState;
  stop?: AbortController;
  /** When how much had arrived, over the last `PACE_MS`. */
  pace?: PacePoint[];
}

export interface ModelDownloadsOptions extends Pick<
  DownloadOptions,
  "fetch" | "retryMs" | "stallMs"
> {
  /** Fetches with the user's sign-in at the hub, for models whose publisher asks for it. */
  signedInFetch?: HubFetch | undefined;
  /** Test seam: a drive of any size. */
  freeBytes?: (dir: string) => Promise<number>;
}

/** The path below `folder`; undefined when it would lead out of it. */
function inside(folder: string, relative: string): string | undefined {
  const base = path.resolve(folder);
  const target = path.resolve(base, relative);
  return target.startsWith(`${base}${path.sep}`) ? target : undefined;
}

async function freeBytes(dir: string): Promise<number> {
  const { bavail, bsize } = await statfs(dir);
  return bavail * bsize;
}

async function filesBelow(folder: string): Promise<string[]> {
  try {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => path.resolve(entry.parentPath, entry.name));
  } catch (error) {
    noteSuppressedError("model-downloads.list", error, "probe");
    return [];
  }
}

export class ModelDownloads {
  private readonly entries = new Map<string, Entry>();
  private notes: FolderNotes;
  private running: Promise<void> | null = null;
  private lastTold = 0;

  constructor(
    readonly dir: string,
    private readonly onChange: (states: DownloadState[]) => void,
    private readonly options: ModelDownloadsOptions = {}
  ) {
    this.notes = readNotes(dir);
    const { downloads, paused = [] } = this.notes;
    for (const download of downloads) {
      this.add(download, paused.includes(download.id) ? "paused" : "waiting");
    }
    this.next();
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  states(): DownloadState[] {
    return [...this.entries.values()].map(({ state }) => state);
  }

  /** Starts a download, or continues one that was paused or failed. */
  start(download: ModelDownload): void {
    const known = this.entries.get(download.id);
    if (known?.state.phase === "running" || known?.state.phase === "waiting") return;
    // What was begun is finished as it was begun, even if the repository changed since.
    this.add(known?.download ?? download, "waiting", known?.state.bytes);
    this.changed();
    this.next();
  }

  /** Continues one that was paused or failed. */
  resume(id: string): void {
    const known = this.entries.get(id);
    if (known) this.start(known.download);
  }

  pause(id: string): void {
    const entry = this.entries.get(id);
    if (!entry || entry.state.phase === "failed") return;
    this.set(entry, { phase: "paused" });
    entry.stop?.abort();
    this.changed();
  }

  /** Ends a download and deletes what arrived of it. */
  async cancel(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    entry.stop?.abort();
    this.changed();
    if (entry.stop) await this.running;
    await this.removeArrived(entry.download);
  }

  /** Whether a download in the list writes this file, or will. */
  private isWanted(target: string): boolean {
    return [...this.entries.values()].some(({ download: { repo, files } }) =>
      files.some((file) => inside(path.join(this.dir, repo), file.path) === target)
    );
  }

  /** What another version of the repository needs too, such as its image part, stays. */
  private async removeArrived({ repo, files }: ModelDownload): Promise<void> {
    const folder = path.join(this.dir, repo);
    const targets = files.flatMap((file) => inside(folder, file.path) ?? []);
    const weights = new Set(
      readGgufRepository(repo, files).versions.flatMap((version) =>
        version.files.map((file) => inside(folder, file.path))
      )
    );
    const mine = new Set(targets.flatMap((target) => [target, `${target}${PART_SUFFIX}`]));
    const isShared = (await filesBelow(folder)).some((file) => !mine.has(file));
    for (const target of targets) {
      if (this.isWanted(target)) continue;
      await rm(`${target}${PART_SUFFIX}`, { force: true });
      if (!isShared || weights.has(target)) await rm(target, { force: true });
      await removeEmpty(path.dirname(target), path.resolve(this.dir));
    }
  }

  /** Stops what runs; it can be continued later. */
  async close(): Promise<void> {
    for (const { stop } of this.entries.values()) stop?.abort();
    this.entries.clear();
    await this.running;
  }

  private add(download: ModelDownload, phase: DownloadPhase, bytes = 0): void {
    const totalBytes = download.files.reduce((sum, file) => sum + file.size, 0);
    this.entries.set(download.id, {
      download,
      state: { id: download.id, phase, bytes, totalBytes }
    });
  }

  private set(entry: Entry, change: Partial<DownloadState>): void {
    const { secondsLeft: _past, ...state } = entry.state;
    entry.state = { ...state, ...change };
    this.onChange(this.states());
  }

  private changed(): void {
    const entries = [...this.entries.values()];
    this.notes.downloads = entries.map(({ download }) => download);
    this.notes.paused = entries.flatMap(({ state }) => (state.phase === "paused" ? state.id : []));
    writeNotes(this.dir, this.notes);
    this.onChange(this.states());
  }

  private next(): void {
    if (this.running) return;
    const entry = [...this.entries.values()].find(({ state }) => state.phase === "waiting");
    if (!entry) return;
    this.running = this.run(entry).finally(() => {
      this.running = null;
      this.next();
    });
  }

  private async run(entry: Entry): Promise<void> {
    const stop = new AbortController();
    entry.stop = stop;
    entry.pace = [];
    this.set(entry, { phase: "running" });
    try {
      await this.fetchAll(entry, stop.signal);
      if (this.entries.get(entry.download.id) !== entry) return;
      this.entries.delete(entry.download.id);
      this.changed();
    } catch (error) {
      if (stop.signal.aborted) return;
      noteSuppressedError("model-downloads.run", error, "best-effort");
      const failure = error instanceof DownloadError ? error.code : "unreachable";
      this.set(entry, { phase: "failed", failure });
    } finally {
      delete entry.stop;
    }
  }

  /** Where a file belongs. The hub names it, so it is held to its repository's folder. */
  private target(download: ModelDownload, file: GgufFile): string {
    const target = inside(path.join(this.dir, download.repo), file.path);
    if (!isHubRepo(download.repo) || !target) {
      throw new DownloadError("gone", "The repository names a file outside its folder");
    }
    return target;
  }

  private async fetchAll(entry: Entry, signal: AbortSignal): Promise<void> {
    const { download } = entry;
    const { signedInFetch } = this.options;
    const access = download.gated && signedInFetch ? { fetch: signedInFetch } : {};
    const present: number[] = [];
    for (const file of download.files) present.push(await this.present(download, file, signal));
    await this.checkSpace(entry, present);
    let before = 0;
    for (const file of download.files) {
      signal.throwIfAborted();
      const target = this.target(download, file);
      const complete =
        (await this.isWhole(file, target, signal)) || (await this.reuse(file, target));
      if (!complete) {
        const url = hubFileUrl(download.repo, download.commit, file.path);
        const onProgress = (bytes: number) => this.progress(entry, before + bytes);
        await downloadFile(
          { ...file, url, target },
          { ...this.options, ...access, signal, onProgress }
        );
      }
      if (file.sha256) this.notes.hashes[this.noteOf(target)] = file.sha256;
      writeNotes(this.dir, this.notes);
      before += file.size;
      this.progress(entry, before);
    }
  }

  private noteOf(target: string): string {
    return path.relative(this.dir, target).split(path.sep).join("/");
  }

  private progress(entry: Entry, bytes: number): void {
    entry.state = { ...entry.state, bytes };
    const now = Date.now();
    if (now - this.lastTold < TELL_MS && bytes < entry.state.totalBytes) return;
    this.lastTold = now;
    entry.pace = [...(entry.pace ?? []), { at: now, bytes }].filter(
      ({ at }) => now - at <= PACE_MS
    );
    const secondsLeft = remainingSeconds(entry.pace, entry.state.totalBytes);
    if (secondsLeft !== undefined) entry.state = { ...entry.state, secondsLeft };
    this.onChange(this.states());
  }

  /** Bytes of the file this folder already has, here or under another name. */
  private async present(
    download: ModelDownload,
    file: GgufFile,
    signal: AbortSignal
  ): Promise<number> {
    const target = this.target(download, file);
    if ((await this.isWhole(file, target, signal)) || (await this.sameFile(file))) return file.size;
    return (await sizeOf(`${target}${PART_SUFFIX}`)) ?? 0;
  }

  /** Whether the announced file lies there. One of the same size nobody has checked yet is read once. */
  private async isWhole(file: GgufFile, target: string, signal: AbortSignal): Promise<boolean> {
    if ((await sizeOf(target)) !== file.size) return false;
    if (!file.sha256) return true;
    const note = this.noteOf(target);
    if (!this.notes.hashes[note]) {
      const hash = createHash("sha256");
      await hashInto(hash, target, signal);
      this.notes.hashes[note] = hash.digest("hex");
    }
    return this.notes.hashes[note] === file.sha256;
  }

  private async sameFile(file: GgufFile): Promise<string | undefined> {
    for (const [note, sha256] of Object.entries(this.notes.hashes)) {
      if (!file.sha256 || sha256 !== file.sha256) continue;
      const known = inside(this.dir, note);
      if (known && (await sizeOf(known)) === file.size) return known;
    }
    return undefined;
  }

  /** Versions of a model often share a file: it gets a second name instead of a second download. */
  private async reuse(file: GgufFile, target: string): Promise<boolean> {
    const known = await this.sameFile(file);
    if (!known) return false;
    try {
      await mkdir(path.dirname(target), { recursive: true });
      await rm(target, { force: true });
      // Drives formatted for Windows and Mac alike (exFAT) know no second names.
      await link(known, target).catch((error: unknown) => {
        noteSuppressedError("model-downloads.link", error, "probe");
        return copyFile(known, target);
      });
      return true;
    } catch (error) {
      throw diskFailure(error) ?? error;
    }
  }

  private async checkSpace(entry: Entry, present: readonly number[]): Promise<void> {
    const { totalBytes } = entry.state;
    const missing = totalBytes - present.reduce((sum, bytes) => sum + bytes, 0);
    try {
      await mkdir(this.dir, { recursive: true });
      const free = await (this.options.freeBytes ?? freeBytes)(this.dir);
      if (missing + RESERVE_BYTES <= free) return;
      entry.state = { ...entry.state, missingBytes: missing + RESERVE_BYTES - free };
    } catch (error) {
      throw diskFailure(error) ?? error;
    }
    throw new DownloadError("disk-full", "The drive has too little space");
  }
}
