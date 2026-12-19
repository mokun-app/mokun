import { spawn, type ChildProcess } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractLocalServerOrigins,
  isDevServerUrl,
  localOriginKey
} from "./browser-pane-dev-origins.js";
import { devServerOriginsOfSession, devServersOfSession } from "./browser-pane-dev-origins.js";
import { parseLsofListeners, parseNetstatListeners } from "./listening-port-owner.js";
import { protectSandboxLoopbackPort } from "../shell-sandbox/network-policy.js";

const fakeTasks = vi.hoisted(() => ({ list: [] as object[] }));
vi.mock("../definitions/handlers/shell/shell-task-manager.js", () => ({
  getShellManager: () => ({ list: () => fakeTasks.list })
}));

describe("dev-server origins", () => {
  it("reads the local URLs dev servers print, styling and aliases included", () => {
    const vite =
      "  VITE v5  ready\n  ➜  Local:   http://localhost:\u001b[1m5173\u001b[22m/\n  ➜  Network: use --host";
    const python = "Serving HTTP on 0.0.0.0 port 8000 (http://0.0.0.0:8000/) ...";
    const mixed =
      "app at https://shop.test and docs at http://127.0.0.1:3000/docs, see https://vitejs.dev";
    expect(extractLocalServerOrigins(vite)).toEqual(["http://loopback:5173"]);
    expect(extractLocalServerOrigins(python)).toEqual(["http://loopback:8000"]);
    expect(extractLocalServerOrigins(mixed)).toEqual([
      "https://shop.test:443",
      "http://loopback:3000"
    ]);
    expect(extractLocalServerOrigins("no server here, only https://example.com:5173")).toEqual([]);
  });

  it("matches pages of an announced origin only — same host family and port", () => {
    const origins = extractLocalServerOrigins("Local: http://localhost:5173/");
    expect(isDevServerUrl("http://127.0.0.1:5173/cart?x=1", origins)).toBe(true);
    expect(isDevServerUrl("http://[::1]:5173/", origins)).toBe(true);
    expect(isDevServerUrl("http://localhost:8080/", origins)).toBe(false);
    expect(isDevServerUrl("https://localhost:5173/", origins)).toBe(false);
    expect(isDevServerUrl("http://evil.example:5173/", origins)).toBe(false);
    expect(isDevServerUrl(undefined, origins)).toBe(false);
    expect(isDevServerUrl("http://localhost:5173/", [])).toBe(false);
    expect(localOriginKey("file:///etc/hosts")).toBeNull();
  });
});

describe("listener tables", () => {
  it("reads pid, bound address and port from lsof and netstat", () => {
    const lsof = "p411\nf7\nn*:8099\nf9\nn[::1]:5173\np502\nf3\nn127.0.0.1:3000\n";
    expect(parseLsofListeners(lsof)).toEqual([
      { pid: 411, host: "*", port: 8099 },
      { pid: 411, host: "[::1]", port: 5173 },
      { pid: 502, host: "127.0.0.1", port: 3000 }
    ]);
    const netstat = [
      "  Proto  Local Address          Foreign Address        State           PID",
      "  TCP    0.0.0.0:8099           0.0.0.0:0              LISTENING       411",
      "  TCP    127.0.0.1:52011        127.0.0.1:8099         ESTABLISHED     502",
      "  TCP    [::1]:5173             [::]:0                 LISTENING       411"
    ].join("\n");
    expect(parseNetstatListeners(netstat)).toEqual([
      { pid: 411, host: "0.0.0.0", port: 8099 },
      { pid: 411, host: "[::1]", port: 5173 }
    ]);
  });
});

describe("dev-server origins vs Mokun's own ports", () => {
  it("ignores a protected loopback port a task prints", () => {
    protectSandboxLoopbackPort(47_311);
    const output = "tail: http://127.0.0.1:47311/api\nLocal: http://localhost:5173/";
    expect(extractLocalServerOrigins(output)).toEqual(["http://loopback:5173"]);
  });
});

describe("devServerOriginsOfSession listener check", () => {
  const children: ChildProcess[] = [];
  // Killing the shell alone would orphan the server it started, so a shell runs in its own group.
  const groups: number[] = [];
  afterEach(() => {
    for (const pid of groups.splice(0)) process.kill(-pid, "SIGKILL");
    for (const child of children.splice(0)) child.kill("SIGKILL");
    fakeTasks.list = [];
  });

  const SERVER = `const s=require("http").createServer((q,r)=>r.end("x"));s.listen(0,"127.0.0.1",()=>console.log(s.address().port));`;

  async function listeningServer(wrapInShell: boolean): Promise<{ pid: number; port: number }> {
    const child = wrapInShell
      ? spawn("sh", ["-c", `node -e '${SERVER}'; wait`], {
          stdio: ["ignore", "pipe", "ignore"],
          detached: true
        })
      : spawn(process.execPath, ["-e", SERVER], { stdio: ["ignore", "pipe", "ignore"] });
    if (wrapInShell) groups.push(child.pid!);
    else children.push(child);
    const port = await new Promise<number>((resolve) =>
      child.stdout!.once("data", (chunk: Buffer) => resolve(Number(String(chunk).trim())))
    );
    return { pid: child.pid!, port };
  }

  function originsFor(tasks: object[]): string[] {
    fakeTasks.list = tasks;
    return devServerOriginsOfSession("/ws", "s1");
  }

  const task = (id: string, pid: number, port: number) => ({
    id,
    pid,
    status: "running",
    owner: { sessionId: "s1" },
    output: `Local: http://localhost:${port}/`
  });

  it("accepts a printed origin whose port a child of the task listens on", async () => {
    const { pid, port } = await listeningServer(true);
    expect(originsFor([task("t1", pid, port)])).toEqual([`http://loopback:${port}`]);
  });

  it("keeps asking when the task only prints a port another process listens on", async () => {
    const other = await listeningServer(false);
    const idle = spawn("sleep", ["30"], { stdio: "ignore" });
    children.push(idle);
    expect(originsFor([task("t2", idle.pid!, other.port)])).toEqual([]);
  });

  it("keeps asking for a printed port nobody listens on", async () => {
    const idle = spawn("sleep", ["30"], { stdio: "ignore" });
    children.push(idle);
    expect(originsFor([task("t3", idle.pid!, 1)])).toEqual([]);
  });

  it("accepts a loopback server whose task printed nothing", async () => {
    const { pid, port } = await listeningServer(true);
    expect(originsFor([{ ...task("t6", pid, port), output: "" }])).toEqual([
      `http://loopback:${port}`
    ]);
  });

  it("lists each listening port with the task that holds it", async () => {
    const { pid, port } = await listeningServer(true);
    fakeTasks.list = [
      { ...task("t4", pid, port), command: "pnpm run dev", startedAt: 1_700_000_000_000 },
      { ...task("t5", pid, port), owner: { sessionId: "other" }, command: "x", startedAt: 1 }
    ];
    expect(devServersOfSession("/ws", "s1")).toEqual([
      {
        origin: `http://loopback:${port}`,
        url: `http://localhost:${port}`,
        port,
        taskId: "t4",
        command: "pnpm run dev",
        startedAt: 1_700_000_000_000
      }
    ]);
  });
});
