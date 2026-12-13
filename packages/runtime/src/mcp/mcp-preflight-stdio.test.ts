import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { probeMcpServer } from "./mcp-preflight.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

describe("probeMcpServer for a stdio server", () => {
  it("starts the command, lists its tools and reports ready", async () => {
    const report = await probeMcpServer({
      command: process.execPath,
      args: [path.join(HERE, "fixtures", "mcp-echo-server.mjs")],
      timeoutMs: 15_000
    });
    expect(report.transport).toBe("stdio");
    expect(report.status).toBe("ready");
    expect(report.initialize).toBe("ok");
    expect(report.tools?.items.map((tool) => tool.name)).toEqual(["eval_echo"]);
    expect(report.summary?.tone).toBe("ok");
    expect(report.summary?.lines.some((line) => line.startsWith("Tools: 1"))).toBe(true);
  });

  it("names why a command that dies on start never answered", async () => {
    const report = await probeMcpServer({
      command: process.execPath,
      args: ["-e", "process.stderr.write('dice: module dicelib is missing\\n'); process.exit(2)"],
      timeoutMs: 10_000
    });
    expect(report.status).toBe("error");
    expect(report.summary?.tone).toBe("error");
    expect(report.summary?.lines.join("\n")).toMatch(/module dicelib is missing/);
  });

  it("reports a command that does not exist as an error, not a throw", async () => {
    const report = await probeMcpServer({
      command: "mokun-no-such-mcp-binary",
      timeoutMs: 10_000
    });
    expect(report.status).toBe("error");
    expect(report.warnings.length).toBeGreaterThan(0);
  });
});
