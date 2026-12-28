import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import { openTerminalClient, terminalRequest } from "./terminal-client.js";

describe("terminalRequest", () => {
  it("opens the client for nothing, a folder and the client's own options", () => {
    for (const args of [[], ["."], ["../harbour"], ["-c"], ["--help"], ["-m", "tide-large"]]) {
      expect(terminalRequest(args)).toEqual({ kind: "client" });
    }
  });

  it("keeps every command, known subcommand or not", () => {
    expect(terminalRequest(["mcp", "status"])).toEqual({
      kind: "command",
      args: ["mcp", "status"]
    });
    expect(terminalRequest(["docs"])).toEqual({ kind: "command", args: ["docs"] });
  });

  it("answers -p without a screen, options before and after it included", () => {
    expect(terminalRequest(["-c", "-p", "count the boats"])).toEqual({
      kind: "command",
      args: ["exec", "-c", "-p", "count the boats"]
    });
  });
});

describe("openTerminalClient", () => {
  const loaded = globalThis as { __terminalClientLoaded?: boolean };
  afterEach(() => delete loaded.__terminalClientLoaded);

  it("loads the client beside the host's folder, and says so when there is none", async () => {
    const root = makeTempDirSync("terminal-client-");
    const entry = pathToFileURL(path.join(root, "host-dist", "bin.js")).href;
    await expect(openTerminalClient(entry)).rejects.toThrow("terminal client is missing");
    mkdirSync(path.join(root, "tui-dist"));
    writeFileSync(
      path.join(root, "tui-dist", "main.mjs"),
      "globalThis.__terminalClientLoaded = true;"
    );
    await openTerminalClient(entry);
    expect(loaded.__terminalClientLoaded).toBe(true);
  });
});
