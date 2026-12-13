/**
 * The browser pane's one cookie profile per runtime: every chat's pane starts
 * with the jar's cookies, and what a pane signs into flows back. Cookies come
 * in from the user's own browser through the import (`cookie-import/`).
 *
 * Persistence: with "stay signed in" the jar is sealed on disk
 * (`utils/sealed-json.ts`, data key in the OS secure store) and survives a
 * restart; without it — or without a secure store — it lives in memory only.
 * The non-secret part of the file remembers whether the user answered the
 * import offer (the pane asks once, then only from its menu).
 *
 * Several panes may run at once: each attachment keeps the cookie set it last
 * agreed with the jar, so a capture writes back only that pane's own changes
 * (sets and removals) — a sign-in in one chat never undoes another's.
 * Incognito chats never attach (`SessionScope`).
 */

import { readFile, rm } from "node:fs/promises";
import path from "node:path";

import type { OsSecretStore } from "../../utils/os-secret-store.js";
import {
  ensureSealKey,
  isSealedBlob,
  readSealKey,
  sealJson,
  unsealJson,
  writeOwnerOnlyFileAtomic,
  type SealedBlob
} from "../../utils/sealed-json.js";
import {
  noteSuppressedError,
  unknownErrorCode,
  unknownErrorMessage
} from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import {
  BrowserCookieImporter,
  groupCookiesBySite
} from "./cookie-import/browser-cookie-import.js";
import type { PaneCookie } from "./cookie-import/browser-cookie-types.js";

/** The slice of Playwright's `BrowserContext` the jar drives. */
export interface CookieJarContext {
  cookies(): Promise<PaneCookie[]>;
  addCookies(cookies: PaneCookie[]): Promise<void>;
  clearCookies(): Promise<void>;
}

export interface BrowserPaneCookieJarOptions {
  /** Null keeps everything in memory (evals, tests). */
  filePath: string | null;
  store: OsSecretStore | null;
  importer?: BrowserCookieImporter;
  /** How often an attached pane's cookies flow back (also on detach). */
  captureIntervalMs?: number;
  now?: () => number;
}

export interface BrowserPaneCookieStatus {
  persist: boolean;
  /** "Stay signed in" needs a secure store to seal the jar. */
  persistAvailable: boolean;
  cookies: number;
  sites: number;
}

export const BROWSER_PANE_COOKIE_KEY_ACCOUNT = "browser-pane-cookie-key";
export const BROWSER_PANE_STORAGE_KEY_ACCOUNT = "browser-pane-storage-key";
/** Directory under the global config dir; never backed up (`backup-include.ts`). */
export const BROWSER_PANE_COOKIE_DIR = "browser-pane";

export function browserPaneCookieJarPath(configDir: string): string {
  return path.join(configDir, BROWSER_PANE_COOKIE_DIR, "cookie-jar.json");
}
const FILE_VERSION = 1;
const ADD_CHUNK = 200;
const SAVE_DEBOUNCE_MS = 1_000; // @provenance design a burst of cookie changes coalesces into one write
const DEFAULT_CAPTURE_INTERVAL_MS = 30_000;

interface JarFile {
  version: typeof FILE_VERSION;
  offerAnswered: boolean;
  persist: boolean;
  sealed?: SealedBlob;
}

interface StorageStateFile {
  version: typeof FILE_VERSION;
  sealed: SealedBlob;
}

/** The sealed storage snapshot lives beside its jar file. */
function storageStatePathOf(jarFilePath: string): string {
  return path.join(path.dirname(jarFilePath), "storage-state.json");
}

interface Attachment {
  context: CookieJarContext;
  /** key → fingerprint of the cookies this pane last agreed with the jar on. */
  baseline: Map<string, string>;
  timer: ReturnType<typeof setInterval> | undefined;
}

function cookieKey(cookie: PaneCookie): string {
  return [cookie.domain, cookie.path, cookie.name, cookie.partitionKey ?? ""].join("\t");
}

function fingerprint(cookie: PaneCookie): string {
  return JSON.stringify([
    cookie.value,
    cookie.expires,
    cookie.httpOnly,
    cookie.secure,
    cookie.sameSite
  ]);
}

function isPaneCookie(value: unknown): value is PaneCookie {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.value === "string" &&
    typeof value.domain === "string" &&
    typeof value.path === "string" &&
    typeof value.expires === "number"
  );
}

/** Adds in chunks; a chunk Chromium refuses is retried cookie by cookie. Returns what was accepted. */
async function addAccepted(
  context: CookieJarContext,
  cookies: readonly PaneCookie[]
): Promise<PaneCookie[]> {
  const accepted: PaneCookie[] = [];
  for (let start = 0; start < cookies.length; start += ADD_CHUNK) {
    const chunk = cookies.slice(start, start + ADD_CHUNK);
    try {
      await context.addCookies(chunk);
      accepted.push(...chunk);
    } catch (chunkError) {
      noteSuppressedError("browser-pane-cookies.add-chunk", chunkError, "probe");
      for (const cookie of chunk) {
        try {
          await context.addCookies([cookie]);
          accepted.push(cookie);
        } catch (error) {
          noteSuppressedError("browser-pane-cookies.add", error, "probe");
        }
      }
    }
  }
  return accepted;
}

export class BrowserPaneCookieJar {
  readonly importer: BrowserCookieImporter;
  private readonly cookies = new Map<string, PaneCookie>();
  private readonly attachments = new Set<Attachment>();
  private readonly listeners = new Set<() => void>();
  private readonly filePath: string | null;
  private readonly store: OsSecretStore | null;
  private readonly captureIntervalMs: number;
  private readonly now: () => number;
  private readonly ready: Promise<void>;
  private loaded = false;
  private offerAnswered = false;
  private persist = false;
  private signOuts = 0;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> = Promise.resolve();

  constructor(options: BrowserPaneCookieJarOptions) {
    this.filePath = options.filePath;
    this.store = options.store;
    this.importer = options.importer ?? new BrowserCookieImporter();
    this.captureIntervalMs = options.captureIntervalMs ?? DEFAULT_CAPTURE_INTERVAL_MS;
    this.now = options.now ?? Date.now;
    this.ready = this.load().finally(() => {
      this.loaded = true;
      this.emit();
    });
  }

  /** Change signal (offer answered, import, clear) for the panes' state. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  /** The pane should offer the import: never answered, and a browser to import from. */
  offerPending(): boolean {
    return this.loaded && !this.offerAnswered && this.importer.sources().length > 0;
  }

  status(): BrowserPaneCookieStatus {
    const live = this.liveCookies();
    return {
      persist: this.persist,
      persistAvailable: this.persistAvailable(),
      cookies: live.length,
      sites: groupCookiesBySite(live).length
    };
  }

  /** A pane's context joins: it gets the jar's cookies; the returned detach captures one last time. */
  async attach(context: CookieJarContext): Promise<() => Promise<void>> {
    await this.ready;
    const attachment: Attachment = { context, baseline: new Map(), timer: undefined };
    const accepted = await addAccepted(context, this.liveCookies());
    for (const cookie of accepted) attachment.baseline.set(cookieKey(cookie), fingerprint(cookie));
    this.attachments.add(attachment);
    attachment.timer = setInterval(
      () => void this.captureSafely(attachment),
      this.captureIntervalMs
    );
    attachment.timer.unref?.();
    let detached = false;
    return async () => {
      if (detached) return;
      detached = true;
      clearInterval(attachment.timer);
      await this.captureSafely(attachment);
      this.attachments.delete(attachment);
    };
  }

  /** Imported cookies join the jar and every open pane at once. */
  async importCookies(
    token: string,
    sites: readonly string[],
    persist: boolean
  ): Promise<{ cookies: number; sites: number }> {
    await this.ready;
    const cookies = this.importer.take(token, sites);
    for (const cookie of cookies) this.cookies.set(cookieKey(cookie), cookie);
    this.offerAnswered = true;
    this.persist = persist && this.persistAvailable();
    await Promise.all(
      [...this.attachments].map(async (attachment) => {
        const accepted = await addAccepted(attachment.context, cookies);
        for (const cookie of accepted)
          attachment.baseline.set(cookieKey(cookie), fingerprint(cookie));
      })
    );
    await this.saveNow();
    this.emit();
    return { cookies: cookies.length, sites: groupCookiesBySite(cookies).length };
  }

  /** "Not now": the pane stops offering; the menu still can. */
  async dismissOffer(): Promise<void> {
    await this.ready;
    this.importer.discard();
    if (this.offerAnswered) return;
    this.offerAnswered = true;
    await this.saveNow();
    this.emit();
  }

  /** How many times {@link clear} ran; a storage snapshot older than the last one is stale. */
  get signOutEpoch(): number {
    return this.signOuts;
  }

  /**
   * Sign out everywhere: the jar and every open pane lose all cookies. A pane
   * that was open keeps its localStorage, which Playwright cannot clear from
   * outside, so its closing snapshot is refused afterwards (`saveStorageState`).
   */
  async clear(): Promise<void> {
    this.signOuts += 1;
    await this.ready;
    this.cookies.clear();
    await Promise.all(
      [...this.attachments].map(async (attachment) => {
        attachment.baseline.clear();
        await attachment.context.clearCookies();
      })
    );
    await this.removeStorageState();
    await this.saveNow();
    this.emit();
  }

  /** Flush every attached pane's pending cookie changes now (a consumer is about to read). */
  async captureNow(): Promise<void> {
    await this.ready;
    await Promise.all([...this.attachments].map((attachment) => this.captureSafely(attachment)));
  }

  /**
   * Push the jar's cookies into a foreign context (verify's own) without
   * registering an attachment: nothing that context does flows back into the
   * shared profile — a verify run's logouts and test accounts stay out.
   */
  async applyCookiesReadonly(
    context: CookieJarContext,
    accept: (cookie: PaneCookie) => boolean = () => true
  ): Promise<void> {
    await this.ready;
    await addAccepted(context, this.liveCookies().filter(accept));
  }

  /**
   * Seal the pane's full storage snapshot (cookies + origins) next to the jar.
   * `epoch` is the {@link signOutEpoch} the pane joined at; a snapshot from
   * before a sign-out would bring the signed-out sessions back.
   */
  async saveStorageState(state: unknown, epoch: number = this.signOuts): Promise<void> {
    await this.ready;
    if (epoch !== this.signOuts) return;
    if (!this.filePath || !this.store || !this.persist) return;
    try {
      const key = await ensureSealKey(this.store, BROWSER_PANE_STORAGE_KEY_ACCOUNT);
      const doc: StorageStateFile = {
        version: FILE_VERSION,
        sealed: sealJson(state, key, BROWSER_PANE_STORAGE_KEY_ACCOUNT)
      };
      await writeOwnerOnlyFileAtomic(storageStatePathOf(this.filePath), JSON.stringify(doc));
    } catch (error) {
      noteSuppressedError("browser-pane-cookies.storage-save", error, "best-effort");
    }
  }

  /** The sealed storage snapshot as JSON for Playwright `newContext({storageState})`, or none. */
  async loadStorageState(): Promise<string | null> {
    await this.ready;
    if (!this.filePath || !this.store || !this.persist) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(storageStatePathOf(this.filePath), "utf8"));
    } catch (error) {
      if (unknownErrorCode(error) !== "ENOENT") {
        noteSuppressedError("browser-pane-cookies.storage-load", error, "probe");
      }
      return null;
    }
    if (!isRecord(parsed) || parsed.version !== FILE_VERSION || !isSealedBlob(parsed.sealed)) {
      return null;
    }
    try {
      const key = await readSealKey(this.store, BROWSER_PANE_STORAGE_KEY_ACCOUNT);
      if (!key) return null;
      const state = unsealJson(parsed.sealed, key);
      return typeof state === "object" && state !== null ? JSON.stringify(state) : null;
    } catch (error) {
      noteSuppressedError("browser-pane-cookies.storage-load", error, "probe");
      return null;
    }
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private persistAvailable(): boolean {
    return this.filePath !== null && this.store !== null;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private liveCookies(): PaneCookie[] {
    const nowSeconds = this.now() / 1000;
    return [...this.cookies.values()].filter(
      (cookie) => cookie.expires <= 0 || cookie.expires > nowSeconds
    );
  }

  private async captureSafely(attachment: Attachment): Promise<void> {
    try {
      await this.capture(attachment);
    } catch (error) {
      // A closed context answers nothing new; its last capture already ran.
      noteSuppressedError("browser-pane-cookies.capture", error, "probe");
    }
  }

  /** This pane's own changes since its baseline flow into the jar. */
  private async capture(attachment: Attachment): Promise<void> {
    const current = new Map<string, PaneCookie>();
    for (const cookie of await attachment.context.cookies()) current.set(cookieKey(cookie), cookie);
    let changed = false;
    for (const [key, cookie] of current) {
      const print = fingerprint(cookie);
      if (attachment.baseline.get(key) === print) continue;
      this.cookies.set(key, cookie);
      changed = true;
    }
    for (const key of attachment.baseline.keys()) {
      if (current.has(key) || !this.cookies.has(key)) continue;
      this.cookies.delete(key);
      changed = true;
    }
    attachment.baseline = new Map([...current].map(([key, cookie]) => [key, fingerprint(cookie)]));
    if (changed && this.persist) this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      void this.saveNow();
    }, SAVE_DEBOUNCE_MS);
    this.saveTimer.unref?.();
  }

  private saveNow(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.saving = this.saving
      .then(() => this.write())
      .catch((error: unknown) => {
        console.warn(`[browser-pane] cookie jar not saved: ${unknownErrorMessage(error)}`);
      });
    return this.saving;
  }

  /** The sealed snapshot holds the same sign-ins as the jar; it goes wherever the jar's content goes. */
  private async removeStorageState(): Promise<void> {
    if (!this.filePath) return;
    try {
      await rm(storageStatePathOf(this.filePath), { force: true });
    } catch (error) {
      noteSuppressedError("browser-pane-cookies.storage-remove", error, "best-effort");
    }
  }

  private async write(): Promise<void> {
    if (!this.filePath) return;
    if (!this.persist) await this.removeStorageState();
    const doc: JarFile = {
      version: FILE_VERSION,
      offerAnswered: this.offerAnswered,
      persist: this.persist
    };
    if (this.persist && this.store) {
      const key = await ensureSealKey(this.store, BROWSER_PANE_COOKIE_KEY_ACCOUNT);
      doc.sealed = sealJson(this.liveCookies(), key, BROWSER_PANE_COOKIE_KEY_ACCOUNT);
    }
    await writeOwnerOnlyFileAtomic(this.filePath, JSON.stringify(doc));
  }

  private async load(): Promise<void> {
    if (!this.filePath) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(this.filePath, "utf8"));
    } catch (error) {
      if (unknownErrorCode(error) !== "ENOENT") {
        console.warn(
          `[browser-pane] unreadable ${path.basename(this.filePath)}: ${unknownErrorMessage(error)}`
        );
      }
      return;
    }
    if (!isRecord(parsed) || parsed.version !== FILE_VERSION) return;
    this.offerAnswered = parsed.offerAnswered === true;
    this.persist = parsed.persist === true && this.persistAvailable();
    if (!this.persist || !this.store || !isSealedBlob(parsed.sealed)) return;
    try {
      const key = await readSealKey(this.store, BROWSER_PANE_COOKIE_KEY_ACCOUNT);
      if (!key) throw new Error("data key missing from the secure store");
      const cookies = unsealJson(parsed.sealed, key);
      if (!Array.isArray(cookies)) return;
      for (const cookie of cookies)
        if (isPaneCookie(cookie)) this.cookies.set(cookieKey(cookie), cookie);
    } catch (error) {
      console.warn(
        `[browser-pane] signed-in sites could not be restored: ${unknownErrorMessage(error)}`
      );
    }
  }
}
