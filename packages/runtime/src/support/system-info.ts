/** Host facts for the diagnostics bundle: what the machine looked like when the log was written. */
import os from "node:os";

/** The only environment variables the bundle reports; the rest of the environment never leaves. */
export const DIAGNOSTIC_ENV_FLAGS = [
  "MOKUN_SESSION_TIMING",
  "MOKUN_LOG_FORMAT",
  "MOKUN_LOG_DIR",
  "MOKUN_DEBUG_CHAT_INTENT",
  "MOKUN_DEBUG_SUPPRESSED"
] as const;

const PROCESS_VERSION_KEYS = ["node", "v8", "modules", "openssl", "uv", "icu"] as const;

export interface SystemInfo {
  collectedAt: string;
  mokun: { buildHash: string | null };
  os: {
    platform: string;
    release: string;
    version: string;
    arch: string;
    uptimeSeconds: number;
  };
  cpu: { model: string | null; count: number };
  memory: { totalBytes: number; freeBytes: number };
  loadAverage: number[];
  runtime: { execPath: string; versions: Record<string, string> };
  envFlags: Record<string, string>;
}

export function collectSystemInfo(
  options: {
    buildHash?: string;
    env?: NodeJS.ProcessEnv;
    now?: Date;
  } = {}
): SystemInfo {
  const env = options.env ?? process.env;
  const cpus = os.cpus();
  const versions: Record<string, string> = {};
  for (const key of PROCESS_VERSION_KEYS) {
    const value = process.versions[key];
    if (value) versions[key] = value;
  }
  const envFlags: Record<string, string> = {};
  for (const name of DIAGNOSTIC_ENV_FLAGS) {
    const value = env[name];
    if (value !== undefined) envFlags[name] = value;
  }
  return {
    collectedAt: (options.now ?? new Date()).toISOString(),
    mokun: { buildHash: options.buildHash ?? null },
    os: {
      platform: os.platform(),
      release: os.release(),
      version: os.version(),
      arch: os.arch(),
      uptimeSeconds: Math.round(os.uptime())
    },
    cpu: { model: cpus[0]?.model ?? null, count: cpus.length },
    memory: { totalBytes: os.totalmem(), freeBytes: os.freemem() },
    loadAverage: os.loadavg().map((load) => Math.round(load * 100) / 100),
    runtime: { execPath: process.execPath, versions },
    envFlags
  };
}
