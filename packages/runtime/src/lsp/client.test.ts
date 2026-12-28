import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";

import { LspClient, MAX_SYNCED_DOCUMENTS, languageIdForExtension } from "./client.js";
import { workspaceEditToRenameResult } from "./protocol-results.js";
import type { DetectedServer } from "../contracts/lsp-types.js";

describe("LspClient", () => {
  it("degrades silently when the server process crashes", async () => {
    const server: DetectedServer = {
      id: "crash-test",
      workspaceRoot: process.cwd(),
      commandPath: process.execPath,
      config: {
        command: process.execPath,
        args: ["-e", "process.exit(1)"],
        fileTypes: [".ts"],
        rootMarkers: ["package.json"]
      }
    };

    const client = new LspClient(server);
    const diagnostics = await client.collectFreshDiagnostics(
      `${process.cwd()}/missing.ts`,
      "export const x = 1;\n",
      500
    );
    expect(diagnostics).toEqual({ diagnostics: [], fresh: false });

    const definitions = await client.getDefinition(`${process.cwd()}/missing.ts`, 1, 1, 500);
    expect(definitions).toEqual([]);

    await client.shutdown();
  });
});

describe("LspClient process lifecycle", () => {
  const lspScript = (body: string): string => `
    const fs = require("node:fs");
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
        const send = (m) => process.stdout.write(frame(m));
        ${body}
      }
    });`;

  /** A server whose script gets `process.argv[1]` = a log file in its own temp workspace. */
  async function serverFor(script: string): Promise<{ server: DetectedServer; log: string }> {
    const { makeTempDir } = await import("@mokun/core/test-support");
    const dir = await makeTempDir("mokun-lsp-life-");
    const log = `${dir}/server.log`;
    return {
      log,
      server: {
        id: "life-test",
        workspaceRoot: dir,
        commandPath: process.execPath,
        config: {
          command: process.execPath,
          args: ["-e", script, log],
          fileTypes: [".ts"],
          rootMarkers: ["package.json"],
          settings: { python: { analysis: { depth: 3 } } }
        }
      }
    };
  }

  it("starts a fresh server, with a fresh initialize, after the running one died", async () => {
    const { server, log } = await serverFor(
      lspScript(`
        if (msg.method === "initialize") {
          fs.appendFileSync(process.argv[1], "init\\n");
          send({ jsonrpc: "2.0", id: msg.id, result: {} });
        }
        if (msg.method === "textDocument/didOpen") process.exit(0);`)
    );
    const client = new LspClient(server);
    const file = `${server.workspaceRoot}/a.ts`;
    const { readFileSync } = await import("node:fs");

    // The start gets its own budget: a 400 ms one also covers spawning node, and a
    // start that misses it holds the client in its retry cooldown for the rest of the test.
    await client.connect(10_000);
    await client.collectFreshDiagnostics(file, "export const a = 1;\n", 400);
    await vi.waitFor(
      async () => {
        await client.connect(10_000);
        await client.collectFreshDiagnostics(file, "export const a = 2;\n", 400);
        expect(readFileSync(log, "utf8").trim().split("\n").length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 10_000 }
    );
    await client.shutdown();
  });

  it("asks a server that never publishes for its diagnostics, and only such a server", async () => {
    const { server, log } = await serverFor(
      lspScript(`
        if (msg.method === "initialize") {
          fs.appendFileSync(process.argv[1], String("diagnostic" in msg.params.capabilities.textDocument) + "\\n");
          send({ jsonrpc: "2.0", id: msg.id, result: {} });
        }
        if (msg.method === "textDocument/diagnostic") {
          const start = { line: 1, character: 13 };
          send({ jsonrpc: "2.0", id: msg.id, result: { kind: "full", items: [
            { range: { start, end: start }, severity: 1, source: "ts", message: "Not a string." }
          ] } });
        }`)
    );
    const { readFileSync } = await import("node:fs");
    const file = `${server.workspaceRoot}/cart.ts`;
    const text = "export const count = 3;\nexport const total: string = count;\n";

    const asked = new LspClient({
      ...server,
      config: { ...server.config, pullsDiagnostics: true }
    });
    await asked.connect(10_000);
    const answer = await asked.collectFreshDiagnostics(file, text, 5_000);
    expect(answer.fresh).toBe(true);
    expect(answer.diagnostics).toMatchObject([
      { line: 2, column: 14, severity: "error", message: "Not a string." }
    ]);
    await asked.shutdown();

    const silent = new LspClient(server);
    await silent.connect(10_000);
    expect(await silent.collectFreshDiagnostics(file, text, 300)).toEqual({
      diagnostics: [],
      fresh: false
    });
    await silent.shutdown();
    expect(readFileSync(log, "utf8")).toBe("true\nfalse\n");
  });

  it("greets the server with the empty params the protocol asks for", async () => {
    const { server, log } = await serverFor(
      lspScript(`
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: {} });
        if (msg.method === "initialized") fs.writeFileSync(process.argv[1], JSON.stringify(msg.params ?? null));`)
    );
    const client = new LspClient(server);
    await client.connect(10_000);
    const { readFileSync } = await import("node:fs");
    await vi.waitFor(() => expect(readFileSync(log, "utf8")).toBe("{}"), { timeout: 5_000 });
    await client.shutdown();
  });

  it("kills a server whose initialize never answers and does not respawn it at once", async () => {
    const { server, log } = await serverFor(
      `require("node:fs").writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000);`
    );
    const client = new LspClient(server);
    const { readFileSync } = await import("node:fs");

    // The initialize budget also covers booting node; a server killed before its
    // script ran leaves no pid to check. Size the budget from a measured boot.
    const bootStartedAt = performance.now();
    await promisify(execFile)(process.execPath, ["-e", "0"]);
    const budgetMs = Math.max(300, Math.ceil((performance.now() - bootStartedAt) * 4));

    await expect(client.connect(budgetMs)).rejects.toThrow(/timed out/);
    const pid = await vi.waitFor(
      () => {
        const written = Number(readFileSync(log, "utf8"));
        expect(written).toBeGreaterThan(0);
        return written;
      },
      { timeout: 5_000 }
    );
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 5_000 });

    await expect(client.connect(budgetMs)).rejects.toThrow(/failed to start recently/);
    expect(Number(readFileSync(log, "utf8"))).toBe(pid);
  });

  it("answers workspace/configuration from the server's settings and refuses unknown requests", async () => {
    const { server, log } = await serverFor(
      lspScript(`
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: {} });
        if (msg.method === "initialized") {
          send({ jsonrpc: "2.0", id: 7, method: "workspace/configuration",
            params: { items: [{ section: "python.analysis" }, { section: "missing" }] } });
          send({ jsonrpc: "2.0", id: 8, method: "window/workDoneProgress/create", params: {} });
          send({ jsonrpc: "2.0", id: 9, method: "vendor/unheard-of", params: {} });
        }
        if (msg.id === 7 || msg.id === 8 || msg.id === 9) {
          fs.appendFileSync(process.argv[1], JSON.stringify(msg) + "\\n");
        }`)
    );
    const client = new LspClient(server);
    await client.connect(2_000);

    const { readFileSync, existsSync } = await import("node:fs");
    const lines = (): string[] =>
      existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
    await vi.waitFor(() => expect(lines()).toHaveLength(3));
    const replies = lines().map((line) => JSON.parse(line) as Record<string, any>);
    expect(replies.find((r) => r.id === 7)?.result).toEqual([{ depth: 3 }, null]);
    expect(replies.find((r) => r.id === 8)?.result).toBeNull();
    expect(replies.find((r) => r.id === 9)?.error.code).toBe(-32601);
    await client.shutdown();
  });

  it("turns a server error on rename into a refusal that carries its message", async () => {
    const { server } = await serverFor(
      lspScript(`
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: {} });
        if (msg.method === "textDocument/rename") {
          send({ jsonrpc: "2.0", id: msg.id, error: { code: -32803, message: "cannot rename this element" } });
        }`)
    );
    const client = new LspClient(server);
    const result = await client.rename(`${server.workspaceRoot}/a.ts`, 1, 1, "fresh", 5_000);
    expect(result.status).toBe("refused");
    expect(result.status === "refused" && result.message).toContain("cannot rename this element");
    await client.shutdown();
  });

  it("closes the least recently synced documents beyond the bound", async () => {
    const { server, log } = await serverFor(
      lspScript(`
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: {} });
        if (msg.method === "textDocument/didClose") {
          fs.appendFileSync(process.argv[1], msg.params.textDocument.uri + "\\n");
        }`)
    );
    const client = new LspClient(server);
    for (let i = 0; i <= MAX_SYNCED_DOCUMENTS + 1; i++) {
      await client.openDocument(
        `${server.workspaceRoot}/f${i}.ts`,
        `export const v = ${i};\n`,
        5_000
      );
    }
    const { readFileSync, existsSync } = await import("node:fs");
    await vi.waitFor(() => {
      const closed = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
      expect(closed.map((uri) => uri.slice(uri.lastIndexOf("/") + 1))).toEqual(["f0.ts", "f1.ts"]);
    });
    await client.shutdown();
  });
});

describe("workspaceEditToRenameResult", () => {
  const range = { start: { line: 0, character: 4 }, end: { line: 0, character: 9 } };

  it("maps changes and text-document edits to text edits", () => {
    const viaChanges = workspaceEditToRenameResult({
      changes: { "file:///demo/a.ts": [{ range, newText: "fresh" }] }
    });
    expect(viaChanges).toEqual({
      status: "edits",
      edits: [
        {
          filePath: "/demo/a.ts",
          startLine: 1,
          startColumn: 5,
          endLine: 1,
          endColumn: 10,
          newText: "fresh"
        }
      ]
    });
    const viaDocumentChanges = workspaceEditToRenameResult({
      documentChanges: [
        { textDocument: { uri: "file:///demo/b.ts", version: 1 }, edits: [{ range, newText: "x" }] }
      ]
    });
    expect(viaDocumentChanges.status).toBe("edits");
  });

  it("refuses a result that also creates, renames or deletes files", () => {
    const result = workspaceEditToRenameResult({
      documentChanges: [
        {
          textDocument: { uri: "file:///demo/a.ts", version: 1 },
          edits: [{ range, newText: "x" }]
        },
        { kind: "rename", oldUri: "file:///demo/a.ts", newUri: "file:///demo/b.ts" }
      ]
    });
    expect(result.status).toBe("refused");
    expect(result.status === "refused" && result.message).toContain("rename");
  });

  it("refuses an empty answer", () => {
    expect(workspaceEditToRenameResult(null).status).toBe("refused");
    expect(workspaceEditToRenameResult({ changes: {} }).status).toBe("refused");
  });
});

describe("LspClient progress", () => {
  it("clears the settled flag when the server begins new work", async () => {
    const client = new LspClient({
      id: "p",
      workspaceRoot: process.cwd(),
      commandPath: process.execPath,
      config: { command: process.execPath, fileTypes: [".ts"], rootMarkers: [] }
    });
    const handlers = (
      client as unknown as {
        transport: { notificationHandlers: Map<string, (p: unknown) => void> };
      }
    ).transport.notificationHandlers;
    client.settled = true;
    handlers.get("$/progress")?.({ token: 1, value: { kind: "begin" } });
    expect(client.settled).toBe(false);
    expect(client.isBusy).toBe(true);
    handlers.get("$/progress")?.({ token: 1, value: { kind: "end" } });
    expect(client.isBusy).toBe(false);
  });
});

describe("languageIdForExtension", () => {
  it("sends the JSX-aware ids so tsserver parses .tsx/.jsx as JSX", () => {
    expect(languageIdForExtension(".tsx")).toBe("typescriptreact");
    expect(languageIdForExtension(".jsx")).toBe("javascriptreact");
  });

  it("names every extension the bundled typescript server answers for", () => {
    expect(languageIdForExtension(".ts")).toBe("typescript");
    expect(languageIdForExtension(".mts")).toBe("typescript");
    expect(languageIdForExtension(".cts")).toBe("typescript");
    expect(languageIdForExtension(".js")).toBe("javascript");
    expect(languageIdForExtension(".mjs")).toBe("javascript");
    expect(languageIdForExtension(".cjs")).toBe("javascript");
  });
});

describe("LspClient document sync (live typescript-language-server)", async () => {
  const { existsSync } = await import("node:fs");
  const { mkdir, symlink, writeFile } = await import("node:fs/promises");
  const path = await import("node:path");
  const { makeTempDir } = await import("@mokun/core/test-support");
  const { findServerForExtension } = await import("./detect.js");
  const { getLspClientForFile, shutdownWorkspaceLsp } = await import("./server-session.js");

  const root = await makeTempDir("mokun-lsp-sync-");
  const repoTypescript = path.resolve(import.meta.dirname, "../../../../node_modules/typescript");
  if (existsSync(repoTypescript)) {
    await mkdir(path.join(root, "node_modules"), { recursive: true });
    await symlink(repoTypescript, path.join(root, "node_modules", "typescript"), "dir");
  }
  await writeFile(path.join(root, "tsconfig.json"), '{"compilerOptions":{"strict":true}}', "utf8");
  const file = path.join(root, "a.ts");
  await writeFile(file, "export const n: number = 1;\n", "utf8");
  const hasServer = existsSync(repoTypescript) && findServerForExtension(root, ".ts") !== null;

  // Regression: a second sync used to re-send didOpen, which servers ignore, so
  // every later answer described the FIRST text the server saw.
  it.skipIf(!hasServer)(
    "reports diagnostics for the current text: clean → error → fixed",
    async () => {
      const client = (await getLspClientForFile(root, "a.ts"))!;
      try {
        const clean = await client.collectFreshDiagnostics(
          file,
          "export const n: number = 1;\n",
          15_000
        );
        expect(clean.fresh).toBe(true);
        expect(clean.diagnostics.filter((d) => d.severity === "error")).toEqual([]);

        const broken = await client.collectFreshDiagnostics(
          file,
          'export const n: number = "x";\n',
          15_000
        );
        expect(broken.fresh).toBe(true);
        expect(broken.diagnostics.some((d) => d.severity === "error")).toBe(true);

        const fixed = await client.collectFreshDiagnostics(
          file,
          "export const n: number = 2;\n",
          15_000
        );
        expect(fixed.fresh).toBe(true);
        expect(fixed.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      } finally {
        await shutdownWorkspaceLsp(root);
      }
    },
    60_000
  );

  // Regression: a .tsx opened as plain "typescript" parsed `<nav {...x}>` as a
  // comparison and reported "'>' expected" on correct files.
  it.skipIf(!hasServer)(
    "parses JSX spread in a .tsx file without syntax errors",
    async () => {
      await writeFile(
        path.join(root, "tsconfig.json"),
        '{"compilerOptions":{"strict":true,"jsx":"preserve"}}',
        "utf8"
      );
      const tsx = path.join(root, "nav.tsx");
      const text =
        "declare global { namespace JSX { interface IntrinsicElements { nav: any } } }\n" +
        "export const props = { id: 'main' };\n" +
        "export const view = <nav {...props}>menu</nav>;\n";
      await writeFile(tsx, text, "utf8");
      const client = (await getLspClientForFile(root, "nav.tsx"))!;
      try {
        const result = await client.collectFreshDiagnostics(tsx, text, 15_000);
        expect(result.fresh).toBe(true);
        expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      } finally {
        await shutdownWorkspaceLsp(root);
      }
    },
    60_000
  );
});

describe("LspClient idle reaping", () => {
  it("stops an idle server and starts it again, re-opening documents, on the next call", async () => {
    const { makeTempDir } = await import("@mokun/core/test-support");
    const { readFileSync, existsSync } = await import("node:fs");
    const dir = await makeTempDir("mokun-lsp-idle-");
    const log = `${dir}/server.log`;
    const script = `
      const fs = require("node:fs");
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
          if (msg.method) fs.appendFileSync(process.argv[1], msg.method + "\\n");
          if (msg.id !== undefined && msg.method) process.stdout.write(frame({ jsonrpc: "2.0", id: msg.id, result: msg.method === "shutdown" ? null : {} }));
        }
      });`;
    const server: DetectedServer = {
      id: "idle-test",
      workspaceRoot: dir,
      commandPath: process.execPath,
      config: {
        command: process.execPath,
        args: ["-e", script, log],
        fileTypes: [".ts"],
        rootMarkers: ["package.json"]
      }
    };
    let fire: (() => void) | undefined;
    const client = new LspClient(server, {
      set: (callback) => {
        fire = callback;
        return 1;
      },
      clear: () => {
        fire = undefined;
      }
    });
    const lines = (): string[] =>
      existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
    const file = `${dir}/a.ts`;

    await client.openDocument(file, "export const a = 1;\n", 10_000);
    expect(fire).toBeDefined();
    fire?.();
    await vi.waitFor(() => expect(lines()).toContain("shutdown"), { timeout: 5_000 });

    // The same text again: a warm client would skip it; a restarted server needs the didOpen.
    await client.openDocument(file, "export const a = 1;\n", 10_000);
    await vi.waitFor(() => {
      expect(lines().filter((line) => line === "initialize")).toHaveLength(2);
      expect(lines().filter((line) => line === "textDocument/didOpen")).toHaveLength(2);
    });
    await client.shutdown();
  });
});
