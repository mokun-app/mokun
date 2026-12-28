import { afterEach, describe, expect, it, vi } from "vitest";

// The OS sandbox itself is exercised in jsonrpc-stdio-sandbox.test.ts; here the
// plan is the identity so the transport's own behavior runs on a real child.
vi.mock("../sandbox/resolve-shell-spawn-plan.js", () => ({
  resolveShellSpawnPlan: (input: { env: NodeJS.ProcessEnv; directArgv?: string[] }) => ({
    argv: input.directArgv ?? [],
    env: input.env,
    sandboxed: true
  })
}));
import { resetLoginShellEnvCache } from "../platform/login-shell-env.js";

import { resolveDeadline } from "../utils/learned-deadline.js";
import { JsonRpcStdioTransport, LspRequestTimeoutError, lspRequestClass } from "./jsonrpc-stdio.js";

describe("JsonRpcStdioTransport", () => {
  it("degrades when the child process exits before responding", async () => {
    const transport = new JsonRpcStdioTransport();
    await transport.spawn({
      command: process.execPath,
      sandboxWorkspace: "/work/repo",
      args: ["-e", "process.exit(0)"]
    });

    await expect(transport.request("initialize", {}, 300)).rejects.toThrow(/closed|not connected/i);
    await transport.shutdown();
  });

  describe("child environment", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      resetLoginShellEnvCache();
    });

    it("keeps runtime tokens and provider keys out of the language server", async () => {
      vi.stubEnv("MOKUN_IPC_TOKEN", "ipc-secret");
      vi.stubEnv("OPENAI_API_KEY", "sk-provider");
      vi.stubEnv("MOKUN_LSP_TEST_MARKER", "visible");
      resetLoginShellEnvCache();
      // Minimal LSP-framed responder: answers the first request with what it sees.
      const responder = `
        let buf = "";
        process.stdin.on("data", (chunk) => {
          buf += chunk;
          const start = buf.indexOf("\\r\\n\\r\\n");
          if (start < 0) return;
          const msg = JSON.parse(buf.slice(start + 4));
          const body = JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: {
            ipc: process.env.MOKUN_IPC_TOKEN ?? null,
            provider: process.env.OPENAI_API_KEY ?? null,
            marker: process.env.MOKUN_LSP_TEST_MARKER ?? null,
            hasPath: Boolean(process.env.PATH)
          }});
          process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\\r\\n\\r\\n" + body);
        });`;
      const transport = new JsonRpcStdioTransport();
      await transport.spawn({
        command: process.execPath,
        sandboxWorkspace: "/work/repo",
        args: ["-e", responder]
      });

      const seen = await transport.request("initialize", {}, 5_000);
      expect(seen).toEqual({ ipc: null, provider: null, marker: "visible", hasPath: true });
      await transport.shutdown();
    });
  });

  describe("process lifecycle", () => {
    const echoServer = `
      const frame = (m) => { const b = JSON.stringify(m); return "Content-Length: " + Buffer.byteLength(b) + "\\r\\n\\r\\n" + b; };
      let buf = "";
      process.stdin.on("data", (chunk) => {
        buf += chunk;
        for (;;) {
          const start = buf.indexOf("\\r\\n\\r\\n");
          if (start < 0) return;
          const len = Number(/Content-Length: (\\d+)/i.exec(buf.slice(0, start))[1]);
          if (buf.length < start + 4 + len) return;
          const msg = JSON.parse(buf.slice(start + 4, start + 4 + len));
          buf = buf.slice(start + 4 + len);
          if (msg.method === "ask") {
            process.stdout.write(frame({ jsonrpc: "2.0", id: 90, method: msg.params.method, params: {} }));
          } else if (msg.id === 90) {
            process.stdout.write(frame({ jsonrpc: "2.0", method: "answered", params: msg }));
          } else if (msg.id !== undefined) {
            process.stdout.write(frame({ jsonrpc: "2.0", id: msg.id, result: process.pid }));
          }
        }
      });`;

    it("keeps answering after the server wrote far more than a pipe holds to stderr", async () => {
      const noisy = `process.stderr.write("x".repeat(300000));\n${echoServer}`;
      const transport = new JsonRpcStdioTransport();
      await transport.spawn({
        command: process.execPath,
        sandboxWorkspace: "/work/repo",
        args: ["-e", noisy]
      });
      await expect(transport.request("ping", {}, 5_000)).resolves.toEqual(expect.any(Number));
      await transport.shutdown();
    });

    it("starts a fresh child after the previous one died", async () => {
      const transport = new JsonRpcStdioTransport();
      await transport.spawn({
        command: process.execPath,
        sandboxWorkspace: "/work/repo",
        args: ["-e", "process.exit(0)"]
      });
      await expect(transport.request("ping", {}, 300)).rejects.toThrow();
      await vi.waitFor(() => expect(transport.isClosed).toBe(true));

      await transport.spawn({
        command: process.execPath,
        sandboxWorkspace: "/work/repo",
        args: ["-e", echoServer]
      });
      expect(transport.isClosed).toBe(false);
      await expect(transport.request("ping", {}, 5_000)).resolves.toEqual(expect.any(Number));
      await transport.shutdown();
    });

    it("answers server requests with a handler result, and unknown ones with MethodNotFound", async () => {
      const transport = new JsonRpcStdioTransport();
      const answers: Array<{ result?: unknown; error?: { code: number } }> = [];
      transport.onNotification("answered", (params) =>
        answers.push(params as { result?: unknown; error?: { code: number } })
      );
      transport.onRequest("known/method", () => ["ok"]);
      await transport.spawn({
        command: process.execPath,
        sandboxWorkspace: "/work/repo",
        args: ["-e", echoServer]
      });

      transport.notify("ask", { method: "known/method" });
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      expect(answers[0]?.result).toEqual(["ok"]);

      transport.notify("ask", { method: "unknown/method" });
      await vi.waitFor(() => expect(answers).toHaveLength(2));
      expect(answers[1]?.error?.code).toBe(-32601);
      await transport.shutdown();
    });

    it("keeps the spawn failure as the cause of a failed request", async () => {
      const transport = new JsonRpcStdioTransport();
      await transport.spawn({
        command: "/nonexistent/language-server",
        sandboxWorkspace: "/work/repo"
      });

      await expect(transport.request("initialize", {}, 2_000)).rejects.toThrow(/ENOENT/);
      await vi.waitFor(() => expect(transport.isClosed).toBe(true));
      await expect(transport.request("ping", {}, 300)).rejects.toThrow(/ENOENT/);
    });

    it("tells the server to cancel a request that timed out", async () => {
      const cancelling = `
        const frame = (m) => { const b = JSON.stringify(m); return "Content-Length: " + Buffer.byteLength(b) + "\\r\\n\\r\\n" + b; };
        let buf = "";
        process.stdin.on("data", (chunk) => {
          buf += chunk;
          for (;;) {
            const start = buf.indexOf("\\r\\n\\r\\n");
            if (start < 0) return;
            const len = Number(/Content-Length: (\\d+)/i.exec(buf.slice(0, start))[1]);
            if (buf.length < start + 4 + len) return;
            const msg = JSON.parse(buf.slice(start + 4, start + 4 + len));
            buf = buf.slice(start + 4 + len);
            if (msg.method === "$/cancelRequest") {
              process.stdout.write(frame({ jsonrpc: "2.0", method: "cancelSeen", params: msg.params }));
            }
          }
        });`;
      const transport = new JsonRpcStdioTransport();
      const cancelled: unknown[] = [];
      transport.onNotification("cancelSeen", (params) => cancelled.push(params));
      await transport.spawn({
        command: process.execPath,
        sandboxWorkspace: "/work/repo",
        args: ["-e", cancelling]
      });

      await expect(transport.request("textDocument/hover", {}, 100)).rejects.toBeInstanceOf(
        LspRequestTimeoutError
      );
      await vi.waitFor(() => expect(cancelled).toEqual([{ id: 1 }]));
      await transport.shutdown();
    });

    it("reassembles a frame the server wrote in pieces", async () => {
      const piecewise = `
        let buf = "";
        process.stdin.on("data", (chunk) => {
          buf += chunk;
          const start = buf.indexOf("\\r\\n\\r\\n");
          if (start < 0) return;
          const msg = JSON.parse(buf.slice(start + 4));
          const body = JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: "x".repeat(5000) });
          const frame = "Content-Length: " + Buffer.byteLength(body) + "\\r\\n\\r\\n" + body;
          const cuts = [0, 3, 40, 2500, frame.length];
          for (let i = 0; i < cuts.length - 1; i++) {
            setTimeout(() => process.stdout.write(frame.slice(cuts[i], cuts[i + 1])), i * 15);
          }
          buf = "";
        });`;
      const transport = new JsonRpcStdioTransport();
      await transport.spawn({
        command: process.execPath,
        sandboxWorkspace: "/work/repo",
        args: ["-e", piecewise]
      });
      await expect(transport.request("ping", {}, 5_000)).resolves.toBe("x".repeat(5000));
      await transport.shutdown();
    });

    it("kills a server that ignores the exit request", async () => {
      const transport = new JsonRpcStdioTransport();
      await transport.spawn({
        command: process.execPath,
        sandboxWorkspace: "/work/repo",
        args: ["-e", echoServer]
      });
      const pid = (await transport.request("ping", {}, 5_000)) as number;
      transport.kill();
      await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 5_000 });
    });
  });
});

describe("JsonRpcStdioTransport learned request deadlines", () => {
  const silent = `process.stdin.on("data", () => {});`;
  const echo = `
    let buf = "";
    process.stdin.on("data", (chunk) => {
      buf += chunk;
      for (;;) {
        const start = buf.indexOf("\\r\\n\\r\\n");
        if (start < 0) return;
        const msg = JSON.parse(buf.slice(start + 4));
        buf = "";
        const body = JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: null });
        process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\\r\\n\\r\\n" + body);
      }
    });`;

  it("reports the deadline that cut a request and backs off after repeated timeouts", async () => {
    const transport = new JsonRpcStdioTransport("silent-demo-server");
    await transport.spawn({
      command: process.execPath,
      sandboxWorkspace: "/work/repo",
      args: ["-e", silent]
    });

    const first = await transport.request("textDocument/hover", {}, 150).catch((e: unknown) => e);
    expect(first).toBeInstanceOf(LspRequestTimeoutError);
    expect((first as LspRequestTimeoutError).deadlineMs).toBe(150);
    expect((first as Error).message).toBe(
      "LSP request timed out: textDocument/hover (cut at 150 ms (prior))"
    );

    const second = await transport.request("textDocument/hover", {}, 150).catch((e: unknown) => e);
    expect((second as LspRequestTimeoutError).deadlineMs).toBe(300);
    expect((second as Error).message).toContain("backed off ×2");
    await transport.shutdown();
  });

  it("learns a server's latency and keeps fixed deadlines for unscoped transports", async () => {
    const scoped = new JsonRpcStdioTransport("echo-demo-server");
    await scoped.spawn({
      command: process.execPath,
      sandboxWorkspace: "/work/repo",
      args: ["-e", echo]
    });
    for (let i = 0; i < 20; i++) await scoped.request("textDocument/hover", {}, 5_000);
    const key = lspRequestClass("textDocument/hover", "echo-demo-server");
    const learned = resolveDeadline(key, { floorMs: 1_000, ceilingMs: 15_000, priorMs: 5_000 });
    expect(learned.basis).toBe("learned");
    expect(learned.ms).toBe(1_000);
    await scoped.shutdown();

    const unscoped = new JsonRpcStdioTransport();
    await unscoped.spawn({
      command: process.execPath,
      sandboxWorkspace: "/work/repo",
      args: ["-e", silent]
    });
    const err = await unscoped.request("textDocument/hover", {}, 120).catch((e: unknown) => e);
    expect((err as Error).message).toBe("LSP request timed out: textDocument/hover");
    await unscoped.shutdown();
  });
});
