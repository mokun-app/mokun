import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { getCompanionTokenPath } from "@mokun/core";

import {
  parseCompanionPlatform,
  type CompanionAccess,
  type CompanionDevice,
  type CompanionPlatform
} from "./companion-access.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

import { companionStateDir, loadOrCreateCompanionTls } from "./companion-tls.js";

interface StoredDevice extends CompanionDevice {
  /** SHA-256 hex of the device token; the token itself is shown to the phone once. */
  tokenHash: string;
}

/**
 * How long a pairing code works.
 * @provenance design
 */
export const PAIRING_TTL_MS = 5 * 60_000;
/**
 * `lastSeenAt` reaches disk at most this often per device.
 * @provenance design
 */
const LAST_SEEN_FLUSH_MS = 30_000;

const sha256 = (text: string): Buffer => createHash("sha256").update(text).digest();

/**
 * Paired phones and the pairing window. Tokens are stored as hashes, so the
 * file alone opens nothing; a revoked device's token is simply unknown.
 */
export class CompanionRegistry {
  private devices: StoredDevice[];
  private offer: { codeHash: Buffer; expiresAt: number } | null = null;
  private lastFlushAt = 0;

  constructor(
    private readonly file: string,
    private readonly now: () => number = Date.now
  ) {
    this.devices = this.load();
  }

  authenticate(token: string): { id: string; name: string } | null {
    const hash = sha256(token);
    const device = this.devices.find((d) => {
      const stored = Buffer.from(d.tokenHash, "hex");
      return stored.length === hash.length && timingSafeEqual(stored, hash);
    });
    if (!device) return null;
    device.lastSeenAt = this.now();
    if (device.lastSeenAt - this.lastFlushAt > LAST_SEEN_FLUSH_MS) this.save();
    return { id: device.id, name: device.name };
  }

  createPairing(): { code: string; expiresAt: number } {
    const code = randomBytes(16).toString("base64url");
    const expiresAt = this.now() + PAIRING_TTL_MS;
    this.offer = { codeHash: sha256(code), expiresAt };
    return { code, expiresAt };
  }

  redeemPairing(
    code: string,
    name: string,
    platform?: CompanionPlatform
  ): { device: CompanionDevice; token: string } | null {
    const offer = this.offer;
    if (!offer) return null;
    if (offer.expiresAt <= this.now()) {
      this.offer = null;
      return null;
    }
    if (!timingSafeEqual(offer.codeHash, sha256(code))) return null;
    this.offer = null;
    const token = randomBytes(32).toString("hex");
    const stored: StoredDevice = {
      id: randomUUID(),
      name,
      ...(platform ? { platform } : {}),
      createdAt: this.now(),
      lastSeenAt: null,
      tokenHash: sha256(token).toString("hex")
    };
    this.devices.push(stored);
    this.save();
    return { device: toDevice(stored), token };
  }

  listDevices(): CompanionDevice[] {
    return this.devices.map(toDevice);
  }

  revokeDevice(id: string): boolean {
    const before = this.devices.length;
    this.devices = this.devices.filter((d) => d.id !== id);
    if (this.devices.length === before) return false;
    this.save();
    return true;
  }

  private load(): StoredDevice[] {
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.file, "utf8"));
      const list = (parsed as { devices?: unknown }).devices;
      return Array.isArray(list) ? (list as StoredDevice[]) : [];
    } catch (error) {
      // First start: no file yet.
      noteSuppressedError("companion-registry.load", error, "probe");
      return [];
    }
  }

  private save(): void {
    this.lastFlushAt = this.now();
    mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const scratch = `${this.file}.${process.pid}.tmp`;
    writeFileSync(scratch, JSON.stringify({ version: 1, devices: this.devices }), { mode: 0o600 });
    renameSync(scratch, this.file);
  }
}

function toDevice({ id, name, platform, createdAt, lastSeenAt }: StoredDevice): CompanionDevice {
  const known = parseCompanionPlatform(platform);
  return { id, name, ...(known ? { platform: known } : {}), createdAt, lastSeenAt };
}

/** The Mac-side companion switches, kept beside the device list. */
export class CompanionSettingsStore {
  private allowCode: boolean;

  constructor(private readonly file: string) {
    this.allowCode = readAllowCodeChats(file);
  }

  allowCodeChats(): boolean {
    return this.allowCode;
  }

  setAllowCodeChats(allow: boolean): void {
    this.allowCode = allow;
    mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const scratch = `${this.file}.${process.pid}.tmp`;
    writeFileSync(scratch, JSON.stringify({ version: 1, allowCodeChats: allow }), { mode: 0o600 });
    renameSync(scratch, this.file);
  }
}

function readAllowCodeChats(file: string): boolean {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return (parsed as { allowCodeChats?: unknown }).allowCodeChats !== false;
  } catch (error) {
    // First start: no file yet, code chats are on.
    noteSuppressedError("companion-registry.settings", error, "probe");
    return true;
  }
}

/** Where the companion switches live; the Mac's chat runtime reads them from here too. */
export function companionSettingsFile(configDir: string): string {
  return path.join(companionStateDir(configDir), "settings.json");
}

/**
 * "Allow code chats from your phone" as another process sees it: the phone runtime writes
 * the file, every call re-reads it once it changed.
 */
export function followAllowCodeChats(configDir: string): () => boolean {
  const file = companionSettingsFile(configDir);
  let seen: number | null = null;
  let allow = true;
  return () => {
    let mtime = 0;
    try {
      mtime = statSync(file).mtimeMs;
    } catch (error) {
      noteSuppressedError("companion-registry.followAllowCodeChats", error, "probe");
    }
    if (mtime !== seen) {
      seen = mtime;
      allow = readAllowCodeChats(file);
    }
    return allow;
  };
}

/**
 * A runtime the phone needs and the Mac app has not running: the chat runtime, or the code
 * runtime of a repo. `projectId` is its workspace hash, `workspace` the folder to start it for.
 */
export interface RuntimeWakeRequest {
  projectId: string;
  workspace: string;
  mode: "chat" | "code";
}

/**
 * Wake requests for the phone, waiting for the Mac app to start the runtime. One entry
 * per project (a second ask while one waits changes nothing); the Mac's long poll drains
 * the queue. `workspace` is a Mac path, so only the admin route reads it.
 */
export class RuntimeWakeQueue {
  private readonly pending = new Map<string, RuntimeWakeRequest>();
  private readonly waiters = new Set<() => void>();

  /** True when this call queued the project, false when it was already waiting. */
  enqueue(request: RuntimeWakeRequest): boolean {
    if (this.pending.has(request.projectId)) return false;
    this.pending.set(request.projectId, request);
    for (const wake of [...this.waiters]) wake();
    return true;
  }

  /** Whether a request for this project waits for the Mac. */
  has(projectId: string): boolean {
    return this.pending.has(projectId);
  }

  /** Everything queued, as soon as there is something; `[]` after `timeoutMs` or when `signal` aborts. */
  async take(timeoutMs: number, signal?: AbortSignal): Promise<RuntimeWakeRequest[]> {
    if (this.pending.size === 0) {
      await new Promise<void>((resolve) => {
        const done = (): void => {
          clearTimeout(timer);
          this.waiters.delete(done);
          signal?.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, timeoutMs);
        this.waiters.add(done);
        signal?.addEventListener("abort", done, { once: true });
      });
    }
    if (signal?.aborted) return [];
    const drained = [...this.pending.values()];
    this.pending.clear();
    return drained;
  }
}

/**
 * Companion state older than per-device tokens: the shared token file opened
 * the whole agent to anyone who copied it and could not be revoked per phone,
 * so it is deleted, never honoured.
 */
function retireLegacyCompanionToken(configDir: string): boolean {
  try {
    unlinkSync(getCompanionTokenPath(configDir));
    return true;
  } catch (error) {
    noteSuppressedError("companion-registry.retireLegacyCompanionToken", error, "probe");
    return false;
  }
}

/** The Companion's TLS identity and device registry, ready for the IPC server. */
export function createCompanionAccess(
  configDir: string,
  now: () => number = Date.now
): CompanionAccess {
  if (retireLegacyCompanionToken(configDir)) {
    console.error("[companion] retired the shared token; paired phones must pair again");
  }
  const tls = loadOrCreateCompanionTls(configDir, new Date(now()));
  const registry = new CompanionRegistry(
    path.join(companionStateDir(configDir), "devices.json"),
    now
  );
  const settings = new CompanionSettingsStore(companionSettingsFile(configDir));
  return {
    tls: { key: tls.key, cert: tls.cert },
    fingerprint: tls.fingerprint,
    authenticate: (token) => registry.authenticate(token),
    redeemPairing: (code, name, platform) => registry.redeemPairing(code, name, platform),
    createPairing: () => registry.createPairing(),
    listDevices: () => registry.listDevices(),
    revokeDevice: (id) => registry.revokeDevice(id),
    allowCodeChats: () => settings.allowCodeChats(),
    setAllowCodeChats: (allow) => settings.setAllowCodeChats(allow),
    runtimeWake: new RuntimeWakeQueue()
  };
}
