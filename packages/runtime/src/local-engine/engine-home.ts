/**
 * The engine's own folder: its address, its key and
 * the record of the process that runs. Address and key are readable without a
 * running engine, because a provider's base URL is asked for long before the
 * first request.
 */

import { createHash, createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

import { getGlobalConfigDirFromEnv, getSecretBlobDir } from "@mokun/core";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";

/**
 * The remembered port lies here: above the ports services commonly take and
 * below every system's range for outgoing connections (Linux from 32768).
 * @provenance design
 */
const FIRST_PORT = 20_000;
/** @provenance derived */
const PORT_COUNT = 32_768 - FIRST_PORT;
/** Ports tried past the remembered one before giving up.
 * @provenance cap */
const PORT_ATTEMPTS = 50;

const HOST = "127.0.0.1";

export interface EngineProcessRecord {
  pid: number;
  /** `readPidStartTime`, which a recycled pid does not share; absent where the system has no `ps`. */
  startTime?: string;
}

/** Among the secrets: no sandboxed command reads the key there, and no backup carries it. */
export function defaultEngineHome(): string {
  return path.join(getSecretBlobDir(getGlobalConfigDirFromEnv()), "local-engine");
}

function readJson(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRecord(parsed) ? parsed : {};
  } catch (error) {
    noteSuppressedError("engine-home.read", error, "best-effort");
    return {};
  }
}

function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen({ port, host: HOST, exclusive: true }, () => probe.close(() => resolve(true)));
  });
}

export class EngineHome {
  readonly keyFile: string;
  /** What the engine has read (`saved-states.ts`). */
  readonly statesDir: string;
  private readonly addressFile: string;
  private readonly processFile: string;

  constructor(readonly dir: string = defaultEngineHome()) {
    this.keyFile = path.join(dir, "api-key");
    this.statesDir = path.join(dir, "states");
    this.addressFile = path.join(dir, "address.json");
    this.processFile = path.join(dir, "process.json");
  }

  private write(file: string, text: string): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    writeFileSync(file, text, { mode: 0o600 });
  }

  /** The port last used; before the first start one derived from the folder, so every runtime names the same. */
  port(): number {
    const saved = readJson(this.addressFile).port;
    if (typeof saved === "number" && Number.isInteger(saved)) return saved;
    const hash = createHash("sha256").update(this.dir).digest().readUInt32BE(0);
    return FIRST_PORT + (hash % PORT_COUNT);
  }

  baseUrl(): string {
    return `http://${HOST}:${this.port()}/v1`;
  }

  /** What is learned about a server hangs on its address: another port is taken only when this one is not free. */
  async claimPort(): Promise<number> {
    const remembered = this.port();
    for (let step = 0; step < PORT_ATTEMPTS; step += 1) {
      const port = FIRST_PORT + ((remembered - FIRST_PORT + step) % PORT_COUNT);
      if (!(await portIsFree(port))) continue;
      this.write(this.addressFile, `${JSON.stringify({ port })}\n`);
      return port;
    }
    throw new Error(`no free port near ${remembered}`);
  }

  /** The key only Mokun's requests carry, made on first use. */
  apiKey(): string {
    if (existsSync(this.keyFile)) {
      const saved = readFileSync(this.keyFile, "utf8").trim();
      if (saved) return saved;
    }
    const key = randomBytes(32).toString("hex");
    this.write(this.keyFile, `${key}\n`);
    return key;
  }

  /** Shows that its maker can read the key, without telling it: what starts programs asks for one. */
  proof(nonce: string): string {
    return createHmac("sha256", this.apiKey()).update(nonce).digest("hex");
  }

  recordProcess(record: EngineProcessRecord): void {
    this.write(this.processFile, `${JSON.stringify(record)}\n`);
  }

  recordedProcess(): EngineProcessRecord | undefined {
    const { pid, startTime } = readJson(this.processFile);
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return undefined;
    return { pid, ...(typeof startTime === "string" ? { startTime } : {}) };
  }

  forgetProcess(): void {
    rmSync(this.processFile, { force: true });
  }
}
