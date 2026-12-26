import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

const resolvable = vi.hoisted(
  () =>
    ({
      "alias.example": ["169.254.169.254"],
      "lan-name.example": ["192.168.1.20"],
      "app.localhost": ["127.0.0.1", "::1"],
      "rebind.localhost": ["93.184.216.34"]
    }) as Record<string, string[]>
);
vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => {
    const found = resolvable[host];
    if (!found) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return found.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  }
}));

import { egressAskOf, withEgressApproval } from "../../../approval/egress-approval.js";
import {
  tryShellWaitReadiness,
  waitForPortReady,
  waitForUrlReady
} from "./shell-readiness-wait.js";
import {
  getShellManager,
  killAllShellTasksForWorkspace
} from "../../../shell/shell-task-registry.js";

const roots: string[] = [];

const servers: net.Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  for (const root of roots.splice(0)) killAllShellTasksForWorkspace(root);
});

function freshRoot(): string {
  const root = makeTempDirSync("mokun-readiness-");
  roots.push(root);
  return root;
}

async function untilSettled(root: string, taskId: string): Promise<void> {
  const start = Date.now();
  while (getShellManager(root).get(taskId)?.status === "running") {
    if (Date.now() - start > 10_000) throw new Error("task did not settle");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

function hasOpenssl(): boolean {
  try {
    execFileSync("openssl", ["version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function listen(): Promise<number> {
  return new Promise((resolve) => {
    const server = net.createServer();
    servers.push(server);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

describe("shell-readiness-wait", () => {
  it("waitForPortReady resolves ready once a listener binds", async () => {
    const port = await listen();
    const result = await waitForPortReady(port, 5_000);
    expect(result.ready).toBe(true);
    expect(result.timedOut).toBe(false);
    expect(result.detail).toContain(String(port));
  });

  it("waitForPortReady times out on a closed port", async () => {
    // Bind then close to learn a port that is (very likely) free.
    const port = await listen();
    await new Promise((resolve) => servers.pop()!.close(resolve));
    const result = await waitForPortReady(port, 400);
    expect(result.ready).toBe(false);
    expect(result.timedOut).toBe(true);
  });

  it("waitForUrlReady resolves ready on any HTTP response", async () => {
    const server = net.createServer((socket) => {
      socket.on("data", () => {
        socket.end("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
      });
    });
    servers.push(server);
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        resolve(typeof address === "object" && address ? address.port : 0);
      });
    });
    const result = await waitForUrlReady(`http://127.0.0.1:${port}/`, 5_000);
    expect(result.ready).toBe(true);
    expect(result.timedOut).toBe(false);
  });

  it("waitForUrlReady times out when nothing answers", async () => {
    // Port 1 is reserved and almost never listening.
    const result = await waitForUrlReady("http://127.0.0.1:1/", 400);
    expect(result.ready).toBe(false);
    expect(result.timedOut).toBe(true);
  });

  it("waitForUrlReady never probes a non-loopback host or a non-http scheme", async () => {
    for (const url of [
      "http://169.254.169.254/latest/meta-data/",
      "https://example.com/",
      "http://10.0.0.5:8080/",
      "http://127.0.0.1.evil.example/",
      "http://0.0.0.0:3000/",
      "file:///etc/passwd",
      "not a url"
    ]) {
      const result = await waitForUrlReady(url, 5_000);
      expect(result.ready, url).toBe(false);
      expect(result.timedOut, url).toBe(false);
      expect(result.waitedMs, url).toBe(0);
      expect(result.detail, url).toContain("wait_for=url");
    }
  });

  it("waitForUrlReady probes a *.localhost name like loopback: egressAskOf asks no one for it either", async () => {
    const server = net.createServer((socket) => {
      socket.on("data", () => socket.end("HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n"));
    });
    servers.push(server);
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        resolve(typeof address === "object" && address ? address.port : 0);
      });
    });
    const url = `http://app.localhost:${port}/`;
    expect(egressAskOf("shell_wait", JSON.stringify({ wait_for: "url", url }))).toBeUndefined();
    const result = await waitForUrlReady(url, 5_000);
    expect(result.ready).toBe(true);
    expect(result.detail).not.toContain("wait_for=url probes this machine");
  });

  it("waitForUrlReady probes a non-local host once the user approved that exact URL", async () => {
    const server = net.createServer((socket) => {
      socket.on("data", () => socket.end("HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n"));
    });
    servers.push(server);
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        resolve(typeof address === "object" && address ? address.port : 0);
      });
    });
    // 0.0.0.0 is not a loopback name, yet it reaches this machine: a stand-in for any other host.
    const url = `http://0.0.0.0:${port}/`;
    const approved = await withEgressApproval({ kind: "url_probe", url }, () =>
      waitForUrlReady(url, 5_000)
    );
    expect(approved.ready).toBe(true);
    // The approval covers that URL only, and never cloud metadata.
    const other = await withEgressApproval({ kind: "url_probe", url }, () =>
      waitForUrlReady(`http://0.0.0.0:${port + 1}/`, 5_000)
    );
    expect(other.ready).toBe(false);
    expect(other.waitedMs).toBe(0);
    const metadata = "http://169.254.169.254/latest/";
    const blocked = await withEgressApproval({ kind: "url_probe", url: metadata }, () =>
      waitForUrlReady(metadata, 5_000)
    );
    expect(blocked.ready).toBe(false);
    expect(blocked.detail).toContain("metadata");
  });

  it("waitForUrlReady refuses a name that resolves to metadata or link-local, even approved", async () => {
    const url = "http://alias.example/latest/";
    const blocked = await withEgressApproval({ kind: "url_probe", url }, () =>
      waitForUrlReady(url, 5_000)
    );
    expect(blocked.ready).toBe(false);
    expect(blocked.waitedMs).toBe(0);
    expect(blocked.detail).toContain("metadata or link-local");
  });

  it("waitForUrlReady does not trust a *.localhost name that resolves off this machine", async () => {
    const result = await waitForUrlReady("http://rebind.localhost:3000/", 5_000);
    expect(result.ready).toBe(false);
    expect(result.waitedMs).toBe(0);
    expect(result.detail).toContain("wait_for=url probes this machine");
  });

  it("waitForUrlReady asks for a LAN name by its resolved address, not its spelling", async () => {
    const result = await waitForUrlReady("http://lan-name.example:3000/", 5_000);
    expect(result.ready).toBe(false);
    expect(result.waitedMs).toBe(0);
    expect(result.detail).toContain("unless the user approves");
  });

  it("waitForUrlReady counts a redirect as an answer without following it", async () => {
    const server = net.createServer((socket) => {
      socket.on("data", () => {
        socket.end(
          "HTTP/1.1 302 Found\r\nLocation: http://169.254.169.254/\r\nContent-Length: 0\r\n\r\n"
        );
      });
    });
    servers.push(server);
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        resolve(typeof address === "object" && address ? address.port : 0);
      });
    });
    const result = await waitForUrlReady(`http://localhost:${port}/`, 5_000);
    expect(result.ready).toBe(true);
  });

  it("waitForPortReady sees a server bound to ::1 only", async (ctx) => {
    const server = net.createServer((socket) => socket.end());
    servers.push(server);
    const port = await new Promise<number>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "::1", () => {
        const address = server.address();
        resolve(typeof address === "object" && address ? address.port : 0);
      });
    }).catch(() => 0);
    if (port === 0) return ctx.skip();
    const result = await waitForPortReady(port, 5_000);
    expect(result.ready).toBe(true);
  });

  it.skipIf(!hasOpenssl())(
    "waitForUrlReady counts a self-signed https loopback server as listening",
    async () => {
      const dir = makeTempDirSync("mokun-readiness-cert-");
      execFileSync(
        "openssl",
        [
          "req",
          "-x509",
          "-newkey",
          "rsa:2048",
          "-nodes",
          "-days",
          "1",
          "-subj",
          "/CN=localhost",
          "-keyout",
          path.join(dir, "key.pem"),
          "-out",
          path.join(dir, "cert.pem")
        ],
        { stdio: "ignore" }
      );
      const server = https.createServer(
        {
          key: readFileSync(path.join(dir, "key.pem")),
          cert: readFileSync(path.join(dir, "cert.pem"))
        },
        (_req, res) => res.end("ok")
      );
      servers.push(server);
      const port = await new Promise<number>((resolve) => {
        server.listen(0, "127.0.0.1", () => {
          const address = server.address();
          resolve(typeof address === "object" && address ? address.port : 0);
        });
      });
      const result = await waitForUrlReady(`https://127.0.0.1:${port}/`, 5_000);
      expect(result.ready).toBe(true);
    }
  );

  it("a stopped run ends a port wait at once instead of polling to the budget", async () => {
    const stop = new AbortController();
    const started = Date.now();
    const pending = waitForPortReady(1, 20_000, undefined, stop.signal);
    setTimeout(() => stop.abort(), 50);
    const result = await pending;
    expect(result.ready).toBe(false);
    expect(result.timedOut).toBe(false);
    expect(result.detail).toContain("cancelled");
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("a stopped run ends a URL wait at once", async () => {
    const stop = new AbortController();
    stop.abort();
    const result = await waitForUrlReady("http://127.0.0.1:1/", 20_000, undefined, stop.signal);
    expect(result.timedOut).toBe(false);
    expect(result.detail).toContain("cancelled");
  });

  it("a task that dies on startup ends the wait with its exit code and output tail", async () => {
    const root = freshRoot();
    const task = getShellManager(root).start("echo bind failed; exit 3", 60_000, {
      origin: "start"
    });
    const watched = () => getShellManager(root).get(task.id);
    const result = await waitForPortReady(1, 20_000, watched);
    expect(result.ready).toBe(false);
    expect(result.timedOut).toBe(false);
    expect(result.waitedMs).toBeLessThan(5_000);
    expect(result.exit_code).toBe(3);
    expect(result.output_tail).toContain("bind failed");
  });

  it("a listener from another process does not make a dead task ready", async () => {
    const port = await listen();
    const root = freshRoot();
    const task = getShellManager(root).start("echo EADDRINUSE; exit 1", 60_000, {
      origin: "start"
    });
    await untilSettled(root, task.id);
    const result = await waitForPortReady(port, 5_000, () => getShellManager(root).get(task.id));
    expect(result.ready).toBe(false);
    expect(result.detail).toContain("another process");
    expect(result.exit_code).toBe(1);
  });

  it("a running task whose port answers is ready", async () => {
    const port = await listen();
    const root = freshRoot();
    const task = getShellManager(root).start("sleep 30", 60_000, { origin: "start" });
    const result = await waitForPortReady(port, 5_000, () => getShellManager(root).get(task.id));
    expect(result.ready).toBe(true);
    expect(result.task_status).toBeUndefined();
  });

  it("tryShellWaitReadiness reports an unknown task instead of probing", async () => {
    const out = JSON.parse(
      (await tryShellWaitReadiness(
        { wait_for: "port", port: 1 },
        1_000,
        "nope",
        () => undefined
      )) ?? "{}"
    );
    expect(out.success).toBe(false);
    expect(out.error).toBe("task not found");
  });
});
