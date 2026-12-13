/**
 * The registry allowlist on Linux (same owner as macOS: `registry-proxy.ts`).
 *
 * A bwrap shell runs with `--unshare-net`: its own network namespace has only
 * a loopback device and cannot reach the host's `127.0.0.1`. The standard way
 * out is a Unix socket — the proxy also listens on one, bwrap binds that file
 * into the sandbox, and a tiny in-sandbox bridge accepts TCP on the
 * namespace's `127.0.0.1:<port>` and pipes each connection to the socket. The
 * shell then gets the exact proxy env macOS gets, so every proxy-aware client
 * reaches the registry hosts and nothing else (the proxy decides).
 *
 * Bridge: the runtime's own Node (`process.execPath`, always present; it
 * starts the command only once the listener is up), else `socat`. Neither, or
 * no proxy socket yet: the shell stays fully offline (fail closed) and the
 * plan carries a `networkNote` saying so. Everything here is pure argv/env
 * construction — `resolveShellSpawnPlan` supplies the live inputs.
 */

import { existsSync } from "node:fs";

import { registryProxyEnv } from "./registry-proxy.js";

/**
 * The bridge's port inside the sandbox's own network namespace (any free port works there).
 * @provenance design
 */
export const LINUX_SANDBOX_PROXY_PORT = 3128;

export type LinuxRegistryBridge =
  | { kind: "node"; executable: string }
  | { kind: "socat"; executable: string };

/**
 * Node bridge: `node -e <script> <port> <socket> -- <command…>`. Listens, then
 * runs the command with inherited stdio, forwards signals and mirrors its
 * exit code. A listener that cannot start still runs the command — offline,
 * with a note on stderr.
 */
export const NODE_BRIDGE_SCRIPT = [
  'const net=require("net"),cp=require("child_process"),os=require("os");',
  'const a=process.argv.slice(1);const port=Number(a[0]),sock=a[1],cmd=a.slice(a[2]==="--"?3:2);',
  "let started=false;",
  "const run=(note)=>{if(started)return;started=true;",
  'if(note)process.stderr.write("[mokun sandbox] "+note+"\\n");',
  'const c=cp.spawn(cmd[0],cmd.slice(1),{stdio:"inherit"});',
  'for(const s of ["SIGINT","SIGTERM","SIGHUP"])process.on(s,()=>c.kill(s));',
  'c.on("error",(e)=>{process.stderr.write(e.message+"\\n");process.exit(127);});',
  'c.on("exit",(code,sig)=>process.exit(code??128+((sig&&os.constants.signals[sig])||0)));};',
  "const srv=net.createServer((c)=>{const u=net.connect(sock);",
  'c.on("error",()=>u.destroy());u.on("error",()=>c.destroy());c.pipe(u).pipe(c);});',
  'srv.on("error",(e)=>run("registry allowlist unavailable ("+e.message+"); the network is offline"));',
  'srv.listen(port,"127.0.0.1",()=>run(""));'
].join("");

/**
 * socat bridge: start the listener in the background, wait until the
 * namespace's `/proc/net/tcp` shows it listening (bounded), then exec the
 * command. Outlives nothing: bwrap's PID namespace ends with the command.
 */
export function socatBridgeScript(port: number): string {
  const hexPort = port.toString(16).toUpperCase().padStart(4, "0");
  return [
    '"$0" TCP-LISTEN:"$1",bind=127.0.0.1,reuseaddr,fork UNIX-CONNECT:"$2" 2>/dev/null &',
    "i=0",
    `while ! grep -q ':${hexPort} 00000000:0000 0A' /proc/net/tcp 2>/dev/null; do`,
    '  i=$((i+1)); if [ "$i" -gt 100 ]; then echo "[mokun sandbox] registry allowlist unavailable (socat did not start); the network is offline" >&2; break; fi',
    "  sleep 0.02",
    "done",
    'shift 3; exec "$@"'
  ].join("\n");
}

export interface LinuxBridgeProbe {
  execPath?: string;
  isElectron?: boolean;
  pathEnv?: string;
  exists?: (candidate: string) => boolean;
}

/** The bridge this host can run inside bwrap, or null (stay offline). */
export function resolveLinuxRegistryBridge(
  probe: LinuxBridgeProbe = {}
): LinuxRegistryBridge | null {
  const exists = probe.exists ?? existsSync;
  const execPath = probe.execPath ?? process.execPath;
  const isElectron = probe.isElectron ?? Boolean(process.versions.electron);
  // An Electron binary ignores `-e` unless run as Node; do not guess.
  if (execPath && !isElectron && exists(execPath)) return { kind: "node", executable: execPath };
  for (const dir of (probe.pathEnv ?? process.env.PATH ?? "").split(":")) {
    if (!dir) continue;
    const candidate = `${dir.replace(/\/$/, "")}/socat`;
    if (exists(candidate)) return { kind: "socat", executable: candidate };
  }
  return null;
}

export interface LinuxRegistryAccessInput {
  fullNetwork: boolean;
  /** The proxy's Unix socket (`registryProxySocketPath()`), when it listens. */
  socketPath: string | undefined;
  bridge: LinuxRegistryBridge | null;
  innerArgv: string[];
  port?: number;
  /** The chat's identity at the proxy (`registryProxyEnv`). */
  proxyToken?: string;
}

export interface LinuxRegistryAccessPlan {
  innerArgv: string[];
  env: Record<string, string>;
  /** Host socket to bind into the sandbox at the same path. */
  bindSocket?: string;
  /** Set when an offline shell could not get the allowlist (fail closed). */
  networkNote?: string;
}

/** Shared with the macOS spawn path: an offline sandboxed shell says so. */
export const OFFLINE_NOTE_PREFIX = "Sandboxed shell is fully offline (no package-registry access)";

/** Wrap an offline bwrap shell so it reaches the registry proxy, or say why it cannot. */
export function planLinuxRegistryAccess(input: LinuxRegistryAccessInput): LinuxRegistryAccessPlan {
  if (input.fullNetwork) return { innerArgv: input.innerArgv, env: {} };
  if (!input.socketPath) {
    return {
      innerArgv: input.innerArgv,
      env: {},
      networkNote: `${OFFLINE_NOTE_PREFIX}: the registry proxy is not listening yet.`
    };
  }
  if (!input.bridge) {
    return {
      innerArgv: input.innerArgv,
      env: {},
      networkNote: `${OFFLINE_NOTE_PREFIX}: no bridge into the sandbox (the runtime's Node cannot run as a script host and socat is not installed).`
    };
  }
  const port = input.port ?? LINUX_SANDBOX_PROXY_PORT;
  const innerArgv =
    input.bridge.kind === "node"
      ? [
          input.bridge.executable,
          "-e",
          NODE_BRIDGE_SCRIPT,
          String(port),
          input.socketPath,
          "--",
          ...input.innerArgv
        ]
      : [
          "/bin/sh",
          "-c",
          socatBridgeScript(port),
          input.bridge.executable,
          String(port),
          input.socketPath,
          "--",
          ...input.innerArgv
        ];
  return { innerArgv, env: registryProxyEnv(port, input.proxyToken), bindSocket: input.socketPath };
}
