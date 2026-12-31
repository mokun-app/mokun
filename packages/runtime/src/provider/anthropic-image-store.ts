/**
 * Which images of which chat are stored in the user's Anthropic workspace. One
 * small file per chat and image, so several Mokun processes can write without a
 * lock. A deleted chat's folder moves to `released/`; what is listed there is
 * deleted at Anthropic by whichever gateway of that account runs next
 * (`anthropic-image-files.ts`).
 */

import { existsSync, readFileSync, readdirSync, renameSync, rmSync, mkdirSync } from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { mokunConfigDir } from "../utils/config-dir.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";

export interface StoredImage {
  hash: string;
  fileId: string;
  /** Epoch ms at which Anthropic drops the file on its own. */
  expiresAt: number;
}

const LIVE = "in-use";
const RELEASED = "released";

function storeRoot(): string {
  return path.join(mokunConfigDir(), "anthropic-files");
}

function namesIn(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir) : [];
}

function readRecord(filePath: string): StoredImage | undefined {
  try {
    const raw = asRecord(JSON.parse(readFileSync(filePath, "utf8")));
    if (typeof raw?.fileId !== "string" || typeof raw.expiresAt !== "number") return undefined;
    const hash = path.basename(filePath, ".json");
    return { hash, fileId: raw.fileId, expiresAt: raw.expiresAt };
  } catch (error) {
    noteSuppressedError("anthropic-image-store.readRecord", error, "probe");
    return undefined;
  }
}

function readNote(filePath: string): StoredImage | undefined {
  return existsSync(filePath) ? readRecord(filePath) : undefined;
}

function recordsIn(dir: string): StoredImage[] {
  return namesIn(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => readRecord(path.join(dir, name)))
    .filter((record) => record !== undefined);
}

/** The stored images of one Anthropic account (an opaque id derived from its key). */
export class AnthropicImageStore {
  private readonly live: string;
  private readonly released: string;

  constructor(account: string) {
    this.live = path.join(storeRoot(), account, LIVE);
    this.released = path.join(storeRoot(), account, RELEASED);
  }

  /**
   * The chat's own note, else any chat's: a fork re-sends its source's images
   * and must name the same file.
   */
  find(hash: string, ownChat?: string): StoredImage | undefined {
    const own = ownChat ? readNote(path.join(this.live, ownChat, `${hash}.json`)) : undefined;
    if (own) return own;
    for (const chat of namesIn(this.live)) {
      const record = readNote(path.join(this.live, chat, `${hash}.json`));
      if (record) return record;
    }
    return undefined;
  }

  /** Notes that this chat uses the file; it stays stored until the last such chat is deleted. */
  hold(chat: string, { hash, fileId, expiresAt }: StoredImage): void {
    const filePath = path.join(this.live, chat, `${hash}.json`);
    if (readNote(filePath)?.fileId === fileId) return;
    writeFileAtomic(filePath, JSON.stringify({ fileId, expiresAt }), { durable: false });
  }

  /** Drops every note of a file that is gone at Anthropic. */
  forget(fileId: string): void {
    for (const chat of namesIn(this.live)) {
      const dir = path.join(this.live, chat);
      for (const record of recordsIn(dir)) {
        if (record.fileId === fileId)
          rmSync(path.join(dir, `${record.hash}.json`), { force: true });
      }
    }
  }

  /** Files of deleted chats that no other chat uses. */
  orphans(): StoredImage[] {
    const files = new Map<string, StoredImage>();
    for (const chat of namesIn(this.released)) {
      for (const record of recordsIn(path.join(this.released, chat))) {
        if (this.find(record.hash)?.fileId === record.fileId) this.settle(record.fileId);
        else files.set(record.fileId, record);
      }
    }
    return [...files.values()];
  }

  /** The file is gone, or another chat keeps it: nothing is left to do for the deleted chats. */
  settle(fileId: string): void {
    for (const chat of namesIn(this.released)) {
      const dir = path.join(this.released, chat);
      for (const record of recordsIn(dir)) {
        if (record.fileId === fileId)
          rmSync(path.join(dir, `${record.hash}.json`), { force: true });
      }
      if (recordsIn(dir).length === 0) rmSync(dir, { recursive: true, force: true });
    }
  }
}

/** A chat was deleted: its files are due for deletion, whichever account holds them. */
export function releaseStoredChatImages(chat: string): boolean {
  let released = false;
  for (const account of namesIn(storeRoot())) {
    const from = path.join(storeRoot(), account, LIVE, chat);
    if (!existsSync(from)) continue;
    const to = path.join(storeRoot(), account, RELEASED, chat);
    mkdirSync(path.dirname(to), { recursive: true });
    rmSync(to, { recursive: true, force: true });
    renameSync(from, to);
    released = true;
  }
  return released;
}
