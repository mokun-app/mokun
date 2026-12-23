import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import { StdioMcpClient } from "./mcp-client.js";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

/** The echo server, writing the pid of every process started for it to a file. */
function trackedClient(): { client: StdioMcpClient; pids: () => number[] } {
  const dir = makeTempDirSync("mcp-connect-");
  const log = path.join(dir, "pids.txt");
  const script = path.join(dir, "server.mjs");
  const echo = pathToFileURL(path.join(FIXTURES, "mcp-echo-server.mjs")).href;
  fs.writeFileSync(
    script,
    `import fs from "node:fs";\n` +
      `fs.appendFileSync(${JSON.stringify(log)}, process.pid + "\\n");\n` +
      `await import(${JSON.stringify(echo)});\n`
  );
  const client = new StdioMcpClient({
    id: "tracked",
    command: process.execPath,
    args: [script],
    cwd: FIXTURES,
    timeoutMs: 15_000
  });
  const pids = () =>
    fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map(Number) : [];
  return { client, pids };
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("StdioMcpClient connect", () => {
  let client: StdioMcpClient | undefined;
  afterEach(async () => {
    await client?.disconnect();
  });

  it("starts one process for concurrent connects and leaves none after disconnect", async () => {
    const tracked = trackedClient();
    client = tracked.client;
    await Promise.all([client.connect(), client.connect()]);
    await client.connect();
    expect(tracked.pids()).toHaveLength(1);
    await client.disconnect();
    await vi.waitFor(() => expect(tracked.pids().filter(alive)).toEqual([]));
  });

  it("reports no SDK client until the handshake is over", async () => {
    const tracked = trackedClient();
    client = tracked.client;
    const connecting = client.connect();
    await vi.waitFor(() => expect(tracked.pids()).toHaveLength(1), { interval: 1 });
    const early = client.sdkClient;
    await connecting;
    expect(early).toBeNull();
    expect(client.sdkClient).not.toBeNull();
  });

  it("replays parallel calls on one new process after the server died", async () => {
    const tracked = trackedClient();
    client = tracked.client;
    await client.connect();
    process.kill(tracked.pids()[0]!, "SIGKILL");
    const results = await Promise.all(
      ["a", "b"].map((text) =>
        client!.callTool("eval_echo", { message: text }, undefined, undefined, { replaySafe: true })
      )
    );
    expect(results).toHaveLength(2);
    expect(tracked.pids()).toHaveLength(2);
    await client.disconnect();
    await vi.waitFor(() => expect(tracked.pids().filter(alive)).toEqual([]));
  });

  it("starts nothing that survives a disconnect during the connect", async () => {
    const tracked = trackedClient();
    client = tracked.client;
    const connecting = client.connect().then(
      () => "connected",
      () => "abandoned"
    );
    await client.disconnect();
    expect(await connecting).toBe("abandoned");
    expect(client.sdkClient).toBeNull();
    await vi.waitFor(() => expect(tracked.pids().filter(alive)).toEqual([]));
  });
});
