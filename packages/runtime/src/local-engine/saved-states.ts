/**
 * What the engine has read, kept on disk: reading a long beginning again takes
 * most of a minute on a laptop, loading it back a fraction of a second. Two
 * kinds of file: `head`, the instructions and tools every new chat opens with,
 * and `chat`, the conversation the engine held when it was stopped.
 *
 * They lie in the engine's own folder, which no sandboxed command reads and no
 * backup carries. The engine writes and reads them (`--slot-save-path`); this
 * module names them, keeps them within a share of the free disk and deletes them.
 */

import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync
} from "node:fs";
import { stat, statfs } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

/** Of the disk space that would be free without them.
 * @provenance design */
const DISK_SHARE = 1 / 5;
/** More would hold conversations nobody goes back to.
 * @provenance design */
const MOST_BYTES = 20 * 1024 ** 3;

const hash = (text: string, length: number) =>
  createHash("sha256").update(text).digest("hex").slice(0, length);

/** What a saved state belongs to; it is of no use to any other. */
export interface StateOwner {
  modelFile: string;
  /** Everything a state depends on besides its text: the engine, the model's files, how the conversation is stored. */
  made: string;
}

/** `files`: the engine and all the model is made of; a replaced one makes another owner. */
export async function stateOwner(
  modelFile: string,
  files: readonly string[],
  options: readonly string[]
): Promise<StateOwner> {
  const marks = await Promise.all(
    files.map(async (file) => {
      const { size, mtimeMs } = await stat(file);
      return [file, size, mtimeMs].join(" ");
    })
  );
  return { modelFile, made: [...marks, ...options].join("\n") };
}

interface SavedFile {
  name: string;
  bytes: number;
  usedAt: number;
}

export class SavedStates {
  constructor(
    readonly dir: string,
    /** Test seam: the free space of the disk. */
    private readonly freeBytes: (dir: string) => Promise<number> = async (at) => {
      const { bavail, bsize } = await statfs(at);
      return bavail * bsize;
    }
  ) {}

  /** The engine takes the folder as a start option, so it is there before the first state is. */
  prepare(): string {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    return this.dir;
  }

  /** The name of the beginning these tokens spell. */
  head(tokens: readonly number[], owner: StateOwner): string {
    return this.name("head", tokens.join(" "), owner);
  }

  chat(sessionId: string, owner: StateOwner): string {
    return this.name("chat", sessionId, owner);
  }

  private name(kind: "head" | "chat", of: string, { modelFile, made }: StateOwner): string {
    return `${kind}-${hash(of, 32)}-${hash(modelFile, 16)}-${hash(made, 16)}.bin`;
  }

  has(name: string): boolean {
    return this.files().some((file) => file.name === name);
  }

  /** The most recently used ones stay longest. */
  used(name: string): void {
    const now = new Date();
    this.attempt("used", () => utimesSync(path.join(this.dir, name), now, now));
  }

  /** Whether a state of about this size may be written; `atMost` is what the disk has to hold for certain. */
  async hasRoomFor(bytes: number, atMost: number): Promise<boolean> {
    try {
      const free = await this.freeBytes(this.prepare());
      return bytes <= this.limit(free) && atMost <= free;
    } catch (error) {
      noteSuppressedError("saved-states.room", error, "probe");
      return false;
    }
  }

  private limit(free: number): number {
    return Math.min(MOST_BYTES, (free + this.bytes()) * DISK_SHARE);
  }

  /** After the engine wrote `name`: only this user reads it, and older ones make room. */
  async settle(name: string): Promise<void> {
    this.attempt("settle", () => chmodSync(path.join(this.dir, name), 0o600));
    const subject = name.slice(0, name.lastIndexOf("-") + 1);
    // The same text under another engine or other options is of no use.
    this.removeWhere((other) => other !== name && other.startsWith(subject));
    const limit = this.limit(await this.freeBytes(this.dir));
    const files = this.files().sort((a, b) => b.usedAt - a.usedAt);
    // The beginning in use serves every new chat, a conversation only itself.
    const head = files.find(({ name }) => name.startsWith("head-"));
    let kept = 0;
    for (const file of head ? [head, ...files.filter((other) => other !== head)] : files) {
      if (kept + file.bytes > limit) this.remove(file.name);
      else kept += file.bytes;
    }
  }

  bytes(): number {
    return this.files().reduce((sum, file) => sum + file.bytes, 0);
  }

  remove(name: string): void {
    this.attempt("remove", () => rmSync(path.join(this.dir, name), { force: true }));
  }

  forgetChat(sessionId: string): void {
    const start = `chat-${hash(sessionId, 32)}-`;
    this.removeWhere((name) => name.startsWith(start));
  }

  forgetModel(modelFile: string): void {
    const part = `-${hash(modelFile, 16)}-`;
    this.removeWhere((name) => name.includes(part));
  }

  clear(): void {
    this.removeWhere(() => true);
  }

  private removeWhere(matches: (name: string) => boolean): void {
    for (const { name } of this.files()) if (matches(name)) this.remove(name);
  }

  /** Only files this module named. */
  private files(): SavedFile[] {
    const files: SavedFile[] = [];
    if (!existsSync(this.dir)) return files;
    this.attempt("list", () => {
      for (const name of readdirSync(this.dir)) {
        if (!/^(head|chat)-[0-9a-f-]+\.bin$/.test(name)) continue;
        const { size, mtimeMs } = statSync(path.join(this.dir, name));
        files.push({ name, bytes: size, usedAt: mtimeMs });
      }
    });
    return files;
  }

  private attempt(step: string, work: () => void): void {
    try {
      work();
    } catch (error) {
      noteSuppressedError(`saved-states.${step}`, error, "best-effort");
    }
  }
}
