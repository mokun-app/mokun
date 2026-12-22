/**
 * Downloads of the pane's pages. Playwright keeps a download in a temp folder
 * that vanishes with the browser context, so every `download` event of every
 * tab is streamed into the chat's folder instead (`BrowserPaneDownloadFolder`,
 * the folder `download_file` also writes to), under a name the page does not
 * control: the page's suggestion is reduced to one safe file name and never
 * replaces a file. The stream is counted and stops past the same size limit
 * `download_file` applies. The file is marked as downloaded (macOS quarantine)
 * and never opened or run here.
 */

import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Download, Page, Request } from "playwright";
import { CHAT_UPLOADS_DIR } from "../../chat/chat-session-layout.js";
import { ensureHarnessOwnedExclude } from "../../agent/policy/harness-owned-exclude.js";
import { truncateUtf8Bytes } from "../../utils/text-utils.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { openHarnessOwnedDir } from "../workspace-write/harness-fs.js";
import { MAX_DOWNLOAD_BYTES } from "../definitions/handlers/web-tool-handlers-types.js";
import { trimTrailing } from "../../utils/char-trim.js";

export type BrowserPaneDownloadState = "running" | "done" | "failed";

/** One download as clients and `BrowserPaneState.downloads` show it. */
export interface BrowserPaneDownload {
  id: string;
  /** The saved file's name (page-suggested, made safe). */
  name: string;
  state: BrowserPaneDownloadState;
  bytes?: number;
  /** Absolute path of the saved file, once done. */
  path?: string;
  error?: string;
}

/** What an agent action answers with for a download that started during it. */
export interface BrowserPaneDownloadNote {
  name: string;
  /** Relative to the chat's workspace, once done. */
  path?: string;
  state: BrowserPaneDownloadState;
}

/** Where downloads land (`dir`) and what their paths are shown relative to (`base`). */
export interface BrowserPaneDownloadFolder {
  dir: string;
  base: string;
}

/**
 * Where a chat's downloads go: `uploads/` of a chat's session folder (the
 * folder `download_file` also writes to; an incognito chat's folder is purged
 * with it), `.mokun/downloads/` of a repository (kept out of git).
 */
export function browserPaneDownloadFolder(
  root: string,
  chatMode: boolean
): BrowserPaneDownloadFolder {
  if (!chatMode) {
    void ensureHarnessOwnedExclude(root).catch((error: unknown) => {
      noteSuppressedError("browser-pane-downloads.exclude", error, "best-effort");
    });
  }
  return { dir: path.join(root, chatMode ? CHAT_UPLOADS_DIR : ".mokun/downloads"), base: root };
}

/**
 * Downloads one list keeps; older finished ones drop out of the list (their
 * files stay).
 * @provenance cap
 */
export const BROWSER_PANE_MAX_DOWNLOADS = 20;

/**
 * Longest file name stem in UTF-8 bytes: a name component holds 255, and the
 * extension, a ` (n)` counter and the `.part` suffix come on top.
 * @provenance external
 */
const MAX_NAME_STEM_BYTES = 200;

/** Name the file gets when the page suggests nothing usable. */
const FALLBACK_NAME = "download";

/** Counter attempts before a name is given up as taken. @provenance cap */
const MAX_NAME_ATTEMPTS = 200;

const UNSAFE_NAME_CHARS = /[\u0000-\u001f\u007f<>:"/\\|?*]/g;

/** One file name from a page's suggestion: no folder part, no control or reserved characters, no leading dot. */
export function safeDownloadName(suggested: string): string {
  const last = suggested.split(/[\\/]/).pop() ?? "";
  const cleaned = trimTrailing(
    last
      .replace(UNSAFE_NAME_CHARS, "_")
      .trim()
      .replace(/^[.\s]+/, ""),
    ".",
    true
  );
  if (!cleaned) return FALLBACK_NAME;
  const ext = path.extname(cleaned);
  const stem = truncateUtf8Bytes(
    cleaned.slice(0, cleaned.length - ext.length),
    MAX_NAME_STEM_BYTES
  );
  const name = `${stem}${ext.length <= 16 ? ext : ""}`;
  return name || FALLBACK_NAME;
}

/** Creates a file nobody has: `name`, else `name (2)`, … — the empty file is the claim. */
async function claimFile(dir: string, name: string): Promise<string> {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt += 1) {
    const candidate = path.join(dir, attempt === 1 ? name : `${stem} (${attempt})${ext}`);
    try {
      const handle = await open(candidate, "wx", 0o600);
      await handle.close();
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw new Error(`Too many files named ${name} already exist.`);
}

/** The attribute a browser sets on a file it downloaded, so the OS asks before it is opened. */
function markDownloaded(file: string): Promise<void> {
  if (process.platform !== "darwin") return Promise.resolve();
  const stamp = Math.floor(Date.now() / 1000).toString(16);
  return new Promise((resolve) => {
    execFile("xattr", ["-w", "com.apple.quarantine", `0081;${stamp};Mokun;`, file], (error) => {
      if (error) noteSuppressedError("browser-pane-downloads.quarantine", error, "best-effort");
      resolve();
    });
  });
}

/** Passes bytes through and fails the stream once more than `limit` went by. */
function sizeLimit(limit: number, onBytes: (total: number) => void): Transform {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      total += chunk.length;
      onBytes(total);
      if (total > limit) {
        callback(new Error(`larger than the ${Math.round(limit / 1024 / 1024)} MB download limit`));
        return;
      }
      callback(null, chunk);
    }
  });
}

interface DownloadRecord extends BrowserPaneDownload {
  seq: number;
  /** Relative path, once done. */
  shown?: string;
  finished: Promise<void>;
}

export class BrowserPaneDownloads {
  private readonly records: DownloadRecord[] = [];
  private nextSeq = 1;
  private abort = new AbortController();
  /** Main-frame navigation requests that have neither committed, failed nor become a download. */
  private readonly navigating = new Map<Request, Page>();
  private readonly wakers = new Set<() => void>();

  constructor(
    private readonly deps: {
      folder: () => BrowserPaneDownloadFolder | undefined;
      onChange: () => void;
      /** Test seam: the size limit in bytes. */
      maxBytes?: number;
    }
  ) {}

  /**
   * Listen for the downloads of one tab. A download only announces itself after
   * its navigation request left the page without a document: until a main-frame
   * navigation commits, fails or turns into a download it may still become one.
   */
  watch(page: Page): void {
    page.on("download", (download) => {
      this.settleNavigations(page);
      this.receive(download);
    });
    page.on("request", (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        this.navigating.set(request, page);
      }
    });
    page.on("requestfailed", (request) => {
      if (this.navigating.delete(request)) this.wake();
    });
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) this.settleNavigations(page);
    });
    page.on("close", () => this.settleNavigations(page));
  }

  list(): BrowserPaneDownload[] {
    return this.records.map(({ seq: _seq, shown: _shown, finished: _finished, ...entry }) => ({
      ...entry
    }));
  }

  /** The list as the agent reads it: paths relative to the chat's workspace. */
  listForAgent(): Array<
    BrowserPaneDownloadNote & Pick<BrowserPaneDownload, "id" | "bytes" | "error">
  > {
    return this.records.map((record) => ({
      id: record.id,
      name: record.name,
      state: record.state,
      ...(record.bytes !== undefined ? { bytes: record.bytes } : {}),
      ...(record.shown ? { path: record.shown } : {}),
      ...(record.error ? { error: record.error } : {})
    }));
  }

  /** The browser closed: transfers still running end as failed. */
  close(): void {
    this.abort.abort();
    this.abort = new AbortController();
  }

  /**
   * Take the download baseline before an action; `finish` names the downloads
   * that started after it and gives a small one up to `waitMs` to complete —
   * and a navigation that may still turn out to be one, the same time to say so.
   */
  mark(): { finish: (waitMs: number) => Promise<BrowserPaneDownloadNote[]> } {
    const since = this.nextSeq;
    const before = new Set(this.navigating.keys());
    return {
      finish: async (waitMs) => {
        const deadline = Date.now() + Math.max(0, waitMs);
        const open = (): boolean =>
          [...this.navigating.keys()].some((request) => !before.has(request)) ||
          this.records.some((record) => record.seq >= since && record.state === "running");
        while (open() && Date.now() < deadline) await this.changed(deadline - Date.now());
        return this.records
          .filter((record) => record.seq >= since)
          .map((record) => ({
            name: record.name,
            ...(record.shown ? { path: record.shown } : {}),
            state: record.state
          }));
      }
    };
  }

  /** Resolves when a navigation or download settles, or after `ms`. */
  private changed(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        this.wakers.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      timer.unref?.();
      this.wakers.add(done);
    });
  }

  private wake(): void {
    for (const waker of [...this.wakers]) waker();
  }

  private settleNavigations(page: Page): void {
    for (const [request, owner] of this.navigating)
      if (owner === page) this.navigating.delete(request);
    this.wake();
  }

  private receive(download: Download): void {
    const name = safeDownloadName(download.suggestedFilename());
    const record = {
      id: `download-${this.nextSeq}`,
      seq: this.nextSeq,
      name,
      state: "running"
    } as DownloadRecord;
    this.nextSeq += 1;
    record.finished = this.save(download, record).catch((error: unknown) => {
      record.state = "failed";
      record.error = unknownErrorMessage(error);
    });
    this.records.push(record);
    this.trim();
    this.deps.onChange();
    void record.finished.then(() => {
      this.deps.onChange();
      this.wake();
    });
  }

  /** Drop the oldest finished entries past the cap. */
  private trim(): void {
    while (this.records.length > BROWSER_PANE_MAX_DOWNLOADS) {
      const index = this.records.findIndex((record) => record.state !== "running");
      if (index < 0) return;
      this.records.splice(index, 1);
    }
  }

  private async save(download: Download, record: DownloadRecord): Promise<void> {
    const folder = this.deps.folder();
    if (!folder) throw new Error("This chat has no folder to save downloads in.");
    const dir = await openHarnessOwnedDir(folder.base, path.relative(folder.base, folder.dir));
    const target = await claimFile(dir, record.name);
    const part = `${target}.part`;
    const { signal } = this.abort;
    record.name = path.basename(target);
    try {
      const source = await download.createReadStream();
      await pipeline(
        source,
        sizeLimit(this.deps.maxBytes ?? MAX_DOWNLOAD_BYTES, (total) => {
          record.bytes = total;
        }),
        createWriteStream(part, { flags: "wx", mode: 0o600 }),
        { signal }
      );
      const failure = await download.failure();
      if (failure) throw new Error(failure);
      await rename(part, target);
    } catch (error) {
      await Promise.all([rm(part, { force: true }), rm(target, { force: true })]).catch(
        (cleanup: unknown) =>
          noteSuppressedError("browser-pane-downloads.cleanup", cleanup, "best-effort")
      );
      throw signal.aborted ? new Error("The browser closed during the download.") : error;
    }
    await markDownloaded(target);
    record.path = target;
    record.shown = path.relative(folder.base, target);
    record.state = "done";
  }
}
