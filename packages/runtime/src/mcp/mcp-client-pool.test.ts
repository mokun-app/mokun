import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import { McpClientPool } from "./mcp-client-pool.js";
import { McpToolBridge } from "./mcp-tool-bridge.js";
import { StdioMcpClient, type HttpMcpClient } from "./mcp-client.js";
import { parseMcpServerId } from "../tools/mcp-tool-policy.js";

/** A client double with the surface the pool and the bridge use. */
function fakeClient(id: string) {
  let connected = false;
  const sdk = { getServerCapabilities: () => ({}), sendRootsListChanged: vi.fn(async () => {}) };
  const client = {
    id,
    readOnly: false,
    declaresRoots: true,
    connects: 0,
    disconnects: 0,
    get sdkClient() {
      return connected ? sdk : null;
    },
    deadlineMs: () => 1000,
    connect: async () => {
      connected = true;
      client.connects += 1;
    },
    disconnect: async () => {
      connected = false;
      client.disconnects += 1;
    },
    listTools: async () => [
      { name: "lookup", description: `Tool of ${id}.`, inputSchema: { type: "object" as const } }
    ]
  };
  return client;
}
type Fake = ReturnType<typeof fakeClient>;
const asClient = (client: Fake) => client as unknown as StdioMcpClient | HttpMcpClient;

describe("McpClientPool", () => {
  it("gives two owners one client for the same key and closes it with the last owner", async () => {
    const pool = new McpClientPool<object>();
    const first = {};
    const second = {};
    const create = vi.fn(() => asClient(fakeClient("docs")));

    const a = pool.acquire("docs-key", first, create);
    const b = pool.acquire("docs-key", second, create);

    expect(create).toHaveBeenCalledOnce();
    expect(b.client).toBe(a.client);

    await pool.retain(first);
    expect((a.client as unknown as Fake).disconnects).toBe(0);
    await pool.retain(second);
    expect((a.client as unknown as Fake).disconnects).toBe(1);
    expect(pool.keys()).toEqual([]);
  });

  it("keeps the keys an owner still wants and lets go of the rest", async () => {
    const pool = new McpClientPool<object>();
    const owner = {};
    const kept = pool.acquire("kept", owner, () => asClient(fakeClient("kept")));
    const dropped = pool.acquire("dropped", owner, () => asClient(fakeClient("dropped")));

    await pool.retain(owner, new Set(["kept"]));

    expect((kept.client as unknown as Fake).disconnects).toBe(0);
    expect((dropped.client as unknown as Fake).disconnects).toBe(1);
    expect(pool.keys()).toEqual(["kept"]);
  });

  it("connects once however many owners ask, and again after a disconnect", async () => {
    const pool = new McpClientPool<object>();
    const { client, handle } = pool.acquire("docs", {}, () => asClient(fakeClient("docs")));
    await Promise.all([handle.connect(), handle.connect()]);
    await handle.connect();
    expect((client as unknown as Fake).connects).toBe(1);

    await pool.disconnectAll();
    await handle.connect();
    expect((client as unknown as Fake).connects).toBe(2);
  });

  it("tells each pooled server once that the roots changed", () => {
    const pool = new McpClientPool<object>();
    const fake = fakeClient("docs");
    pool.acquire("docs", {}, () => asClient(fake));
    pool.acquire("docs", {}, () => asClient(fake));
    return fake.connect().then(() => {
      pool.notifyRootsChanged(() => {});
      expect(fake.sdkClient?.sendRootsListChanged).toHaveBeenCalledOnce();
    });
  });
});

describe("roots change notifications", () => {
  it("reach only clients that declared the roots capability, and log nothing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const withRoots = fakeClient("files");
    const without = fakeClient("graph");
    without.declaresRoots = false;
    const bridge = new McpToolBridge();
    bridge.addClient(asClient(withRoots));
    bridge.addClient(asClient(without));
    await bridge.initialize();
    bridge.notifyRootsChanged();
    expect(withRoots.sdkClient?.sendRootsListChanged).toHaveBeenCalledOnce();
    expect(without.sdkClient?.sendRootsListChanged).not.toHaveBeenCalled();

    const pool = new McpClientPool<object>();
    pool.acquire("graph", {}, () => asClient(without));
    pool.notifyRootsChanged(() => {});
    expect(without.sdkClient?.sendRootsListChanged).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("McpToolBridge with a pooled client", () => {
  it("lists the shared client's tools from every bridge and leaves its connection to the pool", async () => {
    const pool = new McpClientPool<object>();
    const shared = fakeClient("docs");
    const own = fakeClient("alpha-only");
    const bridgeA = new McpToolBridge();
    const bridgeB = new McpToolBridge();
    const ownerA = {};
    const ownerB = {};
    const a = pool.acquire("docs", ownerA, () => asClient(shared));
    const b = pool.acquire("docs", ownerB, () => asClient(shared));
    bridgeA.addClient(a.client, a.handle);
    bridgeA.addClient(asClient(own));
    bridgeB.addClient(b.client, b.handle);

    await Promise.all([bridgeA.initialize(), bridgeB.initialize()]);
    const toolsA = (await bridgeA.getTools()).map((tool) => tool.name).sort();
    const toolsB = (await bridgeB.getTools()).map((tool) => tool.name);

    expect(shared.connects).toBe(1);
    expect(toolsA).toEqual(["mcp_alpha-only_lookup", "mcp_docs_lookup"]);
    expect(toolsB).toEqual(["mcp_docs_lookup"]);

    // Shutting a bridge down closes what it owns, never what the pool shares.
    await bridgeA.shutdown();
    expect(own.disconnects).toBe(1);
    expect(shared.disconnects).toBe(0);
  });

  it("publishes the union of every bridge's server ids", async () => {
    const bridgeA = new McpToolBridge();
    const bridgeB = new McpToolBridge();
    bridgeA.addClient(asClient(fakeClient("notes_a")));
    bridgeB.addClient(asClient(fakeClient("notes_b")));

    expect(parseMcpServerId("mcp_notes_a_lookup")).toBe("notes_a");
    expect(parseMcpServerId("mcp_notes_b_lookup")).toBe("notes_b");

    bridgeA.clearClients();
    expect(parseMcpServerId("mcp_notes_b_lookup")).toBe("notes_b");
    bridgeB.clearClients();
  });
});

describe("McpClientPool after a failed first connect", () => {
  it("dials again on the next connect instead of reporting the dead client as connected", async () => {
    const dir = makeTempDirSync("mcp-pool-");
    const script = path.join(dir, "server.mjs");
    writeFileSync(script, "process.exit(1);\n");
    const echo = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "fixtures",
      "mcp-echo-server.mjs"
    );
    const pool = new McpClientPool<object>();
    const { client, handle } = pool.acquire(
      "flaky",
      {},
      () =>
        new StdioMcpClient({
          id: "flaky",
          command: process.execPath,
          args: [script],
          cwd: dir,
          timeoutMs: 15_000
        })
    );
    try {
      await expect(handle.connect()).rejects.toBeDefined();
      expect(client.sdkClient).toBeNull();

      writeFileSync(script, `import ${JSON.stringify(echo)};\n`);
      await handle.connect();
      expect(client.sdkClient).not.toBeNull();
      expect((await client.listTools()).map((tool) => tool.name)).toEqual(["eval_echo"]);
    } finally {
      await pool.disconnectAll();
    }
  });
});
