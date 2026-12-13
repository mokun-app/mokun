/**
 * The "before" of a page: the pictures and style measurements the pane took of
 * a page just before the agent changed files, kept per chat in the chat's own
 * task-state folder (`.mokun/sessions/<id>/browser-baselines/`, removed with
 * the chat by the session deletion). One baseline per origin + path + device;
 * the newest wins, and the store holds a bounded number. Addresses are kept
 * the way the pane state shows them (token values redacted). An incognito chat
 * gets no store: nothing arms the capture there.
 */

import { lstatSync, readFileSync, rmSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

import type { RawPageCapture } from "../../design/design-website-page-script.js";
import { sessionTaskStateDir } from "../../agent/workplan/store.js";
import { writeFileAtomic } from "../../utils/atomic-write.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { openHarnessOwnedDirSync } from "../workspace-write/harness-fs.js";

export type BaselineDevice = "desktop" | "mobile" | "tablet" | "custom";

/**
 * Baselines kept per chat; the oldest go first.
 * @provenance cap
 */
export const BASELINES_MAX = 16;

const FOLDER = "browser-baselines";
const INDEX_FILE = "index.json";

/** What a client needs to offer the comparison; the measurements and the picture stay on disk. */
export interface BaselineMeta {
  key: string;
  url: string;
  title: string;
  device: BaselineDevice;
  viewport: { width: number; height: number };
  /** Capture time, ms since epoch. */
  at: number;
}

export interface Baseline extends BaselineMeta {
  style: RawPageCapture;
  png: Buffer;
}

const DEVICES: ReadonlySet<string> = new Set(["desktop", "mobile", "tablet", "custom"]);

/** origin + path + device: the query and fragment do not make another page. */
export function baselineKey(url: string, device: BaselineDevice): string | null {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "http:" &&
      parsed.protocol !== "https:" &&
      parsed.protocol !== "file:"
    ) {
      return null;
    }
    const origin = parsed.origin === "null" ? `${parsed.protocol}//` : parsed.origin;
    return `${origin}${parsed.pathname}|${device}`;
  } catch (error) {
    noteSuppressedError("browser-pane-baselines.key", error, "probe");
    return null;
  }
}

const fileStem = (key: string): string =>
  createHash("sha256").update(key).digest("hex").slice(0, 24);

function metaOf(value: unknown): BaselineMeta | null {
  if (!isRecord(value)) return null;
  const { key, url, title, device, viewport, at } = value;
  if (typeof key !== "string" || typeof url !== "string" || typeof device !== "string") return null;
  if (!DEVICES.has(device) || typeof at !== "number" || !Number.isFinite(at)) return null;
  if (!isRecord(viewport) || typeof viewport.width !== "number") return null;
  if (typeof viewport.height !== "number") return null;
  return {
    key,
    url,
    title: typeof title === "string" ? title : "",
    device: device as BaselineDevice,
    viewport: { width: viewport.width, height: viewport.height },
    at
  };
}

/** The style file is written by `save` from a `RawPageCapture`; any JSON object read back is taken as one. */
function isStoredCapture(value: unknown): value is RawPageCapture {
  return isRecord(value);
}

/** A regular file only: a link planted in the folder is never followed. */
function readRegular(file: string): Buffer | null {
  try {
    if (!lstatSync(file).isFile()) return null;
    return readFileSync(file);
  } catch (error) {
    noteSuppressedError("browser-pane-baselines.read", error, "probe");
    return null;
  }
}

export class BrowserPaneBaselines {
  private cache: { stamp: string; entries: BaselineMeta[] } | undefined;

  constructor(
    private readonly root: string,
    private readonly sessionId: string
  ) {}

  private get dir(): string {
    return path.join(sessionTaskStateDir(this.root, this.sessionId), FOLDER);
  }

  private entries(): BaselineMeta[] {
    const file = path.join(this.dir, INDEX_FILE);
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat) {
      this.cache = undefined;
      return [];
    }
    const stamp = `${stat.mtimeMs}:${stat.size}`;
    if (this.cache?.stamp === stamp) return this.cache.entries;
    const bytes = readRegular(file);
    let entries: BaselineMeta[] = [];
    try {
      const parsed: unknown = bytes ? JSON.parse(bytes.toString("utf8")) : null;
      if (isRecord(parsed) && Array.isArray(parsed.entries)) {
        entries = parsed.entries.map(metaOf).filter((meta): meta is BaselineMeta => meta !== null);
      }
    } catch (error) {
      noteSuppressedError("browser-pane-baselines.index", error, "probe");
    }
    this.cache = { stamp, entries };
    return entries;
  }

  /** The newest baselines first. */
  list(): BaselineMeta[] {
    return [...this.entries()].sort((a, b) => b.at - a.at);
  }

  /** The baseline's facts without its measurements and picture; null when there is none. */
  peek(key: string): BaselineMeta | null {
    return this.entries().find((entry) => entry.key === key) ?? null;
  }

  load(key: string): Baseline | null {
    const meta = this.peek(key);
    if (!meta) return null;
    const stem = fileStem(key);
    const style = readRegular(path.join(this.dir, `${stem}.json`));
    const png = readRegular(path.join(this.dir, `${stem}.png`));
    if (!style || !png) return null;
    try {
      const parsed: unknown = JSON.parse(style.toString("utf8"));
      return isStoredCapture(parsed) ? { ...meta, style: parsed, png } : null;
    } catch (error) {
      noteSuppressedError("browser-pane-baselines.style", error, "probe");
      return null;
    }
  }

  /** Keep `baseline` as the one of its key, evicting the oldest beyond the bound. */
  save(baseline: Baseline): void {
    const { style, png, ...meta } = baseline;
    openHarnessOwnedDirSync(this.root, path.relative(this.root, this.dir));
    const stem = fileStem(meta.key);
    writeFileAtomic(path.join(this.dir, `${stem}.png`), png, { durable: false });
    writeFileAtomic(path.join(this.dir, `${stem}.json`), JSON.stringify(style), {
      durable: false
    });
    const kept = [...this.entries().filter((entry) => entry.key !== meta.key), meta]
      .sort((a, b) => b.at - a.at)
      .slice(0, BASELINES_MAX);
    const dropped = this.entries().filter(
      (entry) => entry.key !== meta.key && !kept.some((k) => k.key === entry.key)
    );
    writeFileAtomic(
      path.join(this.dir, INDEX_FILE),
      JSON.stringify({ version: 1, entries: kept }),
      {
        durable: false
      }
    );
    this.cache = undefined;
    for (const entry of dropped) this.remove(fileStem(entry.key));
  }

  private remove(stem: string): void {
    for (const ext of ["png", "json"]) {
      try {
        rmSync(path.join(this.dir, `${stem}.${ext}`), { force: true });
      } catch (error) {
        noteSuppressedError("browser-pane-baselines.remove", error, "best-effort");
      }
    }
  }
}
