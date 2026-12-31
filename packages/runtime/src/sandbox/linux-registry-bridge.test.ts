import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  LINUX_SANDBOX_PROXY_PORT,
  NODE_BRIDGE_SCRIPT,
  planLinuxRegistryAccess,
  resolveLinuxRegistryBridge,
  socatBridgeScript
} from "./linux-registry-bridge.js";
import { ensureRegistryProxySocket, registryProxySocketBase } from "./registry-proxy.js";
import { resetShellSandboxRuntimeConfig } from "./sandbox-runtime-config.js";
import { resolveShellSpawnPlan } from "./resolve-shell-spawn-plan.js";

const INNER = ["/bin/sh", "-c", "npm install"];
const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe("planLinuxRegistryAccess", () => {
  it("leaves a full-network shell untouched", () => {
    expect(
      planLinuxRegistryAccess({
        fullNetwork: true,
        socketPath: "/tmp/p.sock",
        bridge: { kind: "node", executable: "/usr/bin/node" },
        innerArgv: INNER
      })
    ).toEqual({ innerArgv: INNER, env: {} });
  });

  it("stays offline and says so without a proxy socket or a bridge (fail closed)", () => {
    const noSocket = planLinuxRegistryAccess({
      fullNetwork: false,
      socketPath: undefined,
      bridge: { kind: "node", executable: "/usr/bin/node" },
      innerArgv: INNER
    });
    expect(noSocket.innerArgv).toEqual(INNER);
    expect(noSocket.env).toEqual({});
    expect(noSocket.bindSocket).toBeUndefined();
    expect(noSocket.networkNote).toMatch(/fully offline/);

    const noBridge = planLinuxRegistryAccess({
      fullNetwork: false,
      socketPath: "/tmp/p.sock",
      bridge: null,
      innerArgv: INNER
    });
    expect(noBridge.innerArgv).toEqual(INNER);
    expect(noBridge.env).toEqual({});
    expect(noBridge.bindSocket).toBeUndefined();
    expect(noBridge.networkNote).toMatch(/socat/);
  });

  it("wraps the command in the Node bridge and sets the macOS proxy env", () => {
    const plan = planLinuxRegistryAccess({
      fullNetwork: false,
      socketPath: "/tmp/p.sock",
      bridge: { kind: "node", executable: "/opt/mokun/node" },
      innerArgv: INNER
    });
    expect(plan.innerArgv).toEqual([
      "/opt/mokun/node",
      "-e",
      NODE_BRIDGE_SCRIPT,
      String(LINUX_SANDBOX_PROXY_PORT),
      "/tmp/p.sock",
      "--",
      ...INNER
    ]);
    expect(plan.bindSocket).toBe("/tmp/p.sock");
    expect(plan.networkNote).toBeUndefined();
    expect(plan.env).toMatchObject({
      HTTPS_PROXY: `http://127.0.0.1:${LINUX_SANDBOX_PROXY_PORT}`,
      npm_config_https_proxy: `http://127.0.0.1:${LINUX_SANDBOX_PROXY_PORT}`,
      NO_PROXY: "localhost,127.0.0.1,::1",
      NODE_USE_ENV_PROXY: "1"
    });
  });

  it("falls back to socat, waiting for the listener before running the command", () => {
    const plan = planLinuxRegistryAccess({
      fullNetwork: false,
      socketPath: "/tmp/p.sock",
      bridge: { kind: "socat", executable: "/usr/bin/socat" },
      innerArgv: INNER
    });
    expect(plan.innerArgv.slice(0, 2)).toEqual(["/bin/sh", "-c"]);
    expect(plan.innerArgv.slice(3)).toEqual([
      "/usr/bin/socat",
      "3128",
      "/tmp/p.sock",
      "--",
      ...INNER
    ]);
    const script = socatBridgeScript(3128);
    expect(plan.innerArgv[2]).toBe(script);
    expect(script).toContain('TCP-LISTEN:"$1",bind=127.0.0.1');
    expect(script).toContain('UNIX-CONNECT:"$2"');
    expect(script).toContain(":0C38 00000000:0000 0A"); // 3128 in /proc/net/tcp, LISTEN
    expect(script).toContain('shift 3; exec "$@"');
  });
});

describe("resolveLinuxRegistryBridge", () => {
  const exists = (present: string[]) => (candidate: string) => present.includes(candidate);

  it("prefers the runtime's own Node", () => {
    expect(
      resolveLinuxRegistryBridge({
        execPath: "/opt/mokun/node",
        isElectron: false,
        pathEnv: "/usr/bin",
        exists: exists(["/opt/mokun/node", "/usr/bin/socat"])
      })
    ).toEqual({ kind: "node", executable: "/opt/mokun/node" });
  });

  it("uses socat when Node cannot run a script, and nothing when neither exists", () => {
    expect(
      resolveLinuxRegistryBridge({
        execPath: "/opt/App/app",
        isElectron: true,
        pathEnv: "/usr/local/bin:/usr/bin/",
        exists: exists(["/opt/App/app", "/usr/bin/socat"])
      })
    ).toEqual({ kind: "socat", executable: "/usr/bin/socat" });
    expect(
      resolveLinuxRegistryBridge({
        execPath: "/opt/App/app",
        isElectron: true,
        pathEnv: "/usr/bin",
        exists: exists([])
      })
    ).toBeNull();
  });
});

function withFakeBwrap(): void {
  const dir = makeTempDirSync("mokun-bwrap-bridge-");
  const fakeBwrap = path.join(dir, "bwrap");
  fs.writeFileSync(fakeBwrap, "#!/bin/sh\n", { mode: 0o755 });
  const prev = process.env.MOKUN_BWRAP_PATH;
  process.env.MOKUN_BWRAP_PATH = fakeBwrap;
  cleanups.push(() => {
    if (prev === undefined) delete process.env.MOKUN_BWRAP_PATH;
    else process.env.MOKUN_BWRAP_PATH = prev;
  });
}

describe("bwrap argv with the registry socket", () => {
  it("binds the proxy socket before the masks and keeps the shell in its own namespace", async () => {
    withFakeBwrap();
    const socket = path.join(makeTempDirSync("mokun-bwrap-sock-"), "registry.sock");
    fs.writeFileSync(socket, "");
    const { buildBwrapArgv } = await import("./linux-bwrap.js");
    const { argv } = buildBwrapArgv(
      { workspaceRoot: process.cwd(), fullNetwork: false, registryProxySocketPath: socket },
      INNER
    );
    const bind = argv.findIndex((arg, i) => arg === "--bind" && argv[i + 1] === socket);
    expect(bind).toBeGreaterThan(0);
    expect(argv[bind + 2]).toBe(socket);
    expect(argv).toContain("--unshare-net");
    expect(bind).toBeLessThan(argv.indexOf("--unshare-net"));
    expect(argv.slice(argv.indexOf("--") + 1)).toEqual(INNER);

    const full = buildBwrapArgv(
      { workspaceRoot: process.cwd(), fullNetwork: true, registryProxySocketPath: socket },
      INNER
    ).argv;
    expect(full).not.toContain(socket);
    expect(full).not.toContain("--unshare-net");
  });

  it("wires the live proxy socket into a Linux spawn plan", async () => {
    withFakeBwrap();
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: "linux" });
    cleanups.push(() => {
      Object.defineProperty(process, "platform", platform);
      resetShellSandboxRuntimeConfig();
    });
    const socket = await ensureRegistryProxySocket();
    expect(socket).toBeTruthy();
    const plan = resolveShellSpawnPlan({
      command: "npm install",
      workspaceRoot: process.cwd(),
      env: { PATH: "/usr/bin" },
      wrapCommand: (cmd) => cmd,
      transport: "pipe",
      config: { mode: "prefer", fullNetwork: false }
    });
    expect(plan.sandboxed).toBe(true);
    expect(plan.networkNote).toBeUndefined();
    expect(plan.argv).toContain(socket);
    const inner = plan.argv.slice(plan.argv.indexOf("--") + 1);
    expect(inner.slice(0, 2)).toEqual([process.execPath, "-e"]);
    expect(plan.env.HTTPS_PROXY).toMatch(
      new RegExp(`^http://mokun:[0-9a-f]+@127\\.0\\.0\\.1:${LINUX_SANDBOX_PROXY_PORT}$`)
    );
    expect(plan.env.PATH).toBe("/usr/bin");
  });
});

/** Run the Node bridge directly (no bwrap) against a proxy on a Unix socket. */
function runBridge(
  port: number,
  socketPath: string,
  command: string[]
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["-e", NODE_BRIDGE_SCRIPT, String(port), socketPath, "--", ...command],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

const CONNECT_PROBE = (port: number, target: string) => [
  process.execPath,
  "-e",
  `const s=require("net").connect(${port},"127.0.0.1",()=>s.write("CONNECT ${target} HTTP/1.1\\r\\nHost: ${target}\\r\\n\\r\\n"));` +
    `s.on("data",(d)=>{process.stdout.write(String(d).split("\\r\\n")[0]);s.destroy();});` +
    `s.on("error",(e)=>{process.stdout.write("ERR "+e.code);});`
];

describe("node registry bridge (live, without bwrap)", () => {
  it("pipes the loopback port to the proxy socket, which still enforces the allowlist", async () => {
    // The production socket (short base: Unix socket paths are length-capped).
    const socketPath = await ensureRegistryProxySocket();
    if (!socketPath) throw new Error("registry proxy socket did not start");
    const port = await freePort();

    const refused = await runBridge(port, socketPath, CONNECT_PROBE(port, "api.github.com:443"));
    expect(refused.stdout).toBe("HTTP/1.1 403 Forbidden");
    expect(refused.code).toBe(0);
  });

  it("keeps the socket path under the Unix length cap", () => {
    expect(registryProxySocketBase("/tmp")).toBe("/tmp");
    expect(registryProxySocketBase(`/var/folders/${"x".repeat(80)}`)).toBe("/tmp");
  });

  it("mirrors the command's exit code", async () => {
    const socketPath = "/nonexistent.sock";
    const port = await freePort();
    const result = await runBridge(port, socketPath, ["/bin/sh", "-c", "exit 7"]);
    expect(result.code).toBe(7);
  });

  it("runs the command offline with a note when the listener cannot start", async () => {
    const blocker = net.createServer();
    cleanups.push(() => blocker.close());
    const port = await new Promise<number>((resolve) =>
      blocker.listen(0, "127.0.0.1", () => resolve((blocker.address() as net.AddressInfo).port))
    );
    const result = await runBridge(port, "/nonexistent.sock", ["/bin/sh", "-c", "echo ran"]);
    expect(result.stdout).toBe("ran\n");
    expect(result.stderr).toContain("registry allowlist unavailable");
    expect(result.code).toBe(0);
  });
});
