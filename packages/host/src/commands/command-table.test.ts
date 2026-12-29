import { describe, expect, it } from "vitest";

import { COMMANDS, resolveCommand } from "./command-table.js";
import { COMMAND_USAGE, terminalRequest } from "./terminal-client.js";

describe("resolveCommand", () => {
  it("runs a listed subcommand", () => {
    expect(resolveCommand(["models", "list"])).toMatchObject({ kind: "run", key: "models list" });
  });

  it("lists a group's subcommands when none is named, and on --help with exit 0", () => {
    for (const group of new Set([...COMMANDS.keys()].map((key) => key.split(" ")[0]!))) {
      const asked = resolveCommand([group, "--help"]);
      expect(asked).toMatchObject({ kind: "usage", code: 0 });
      if (group === "mcp") continue;
      const bare = resolveCommand([group]);
      expect(bare).toMatchObject({ kind: "usage", code: 2 });
      for (const key of COMMANDS.keys()) {
        if (key.startsWith(`${group} `)) {
          expect(bare?.kind === "usage" && bare.text).toContain(`mokun ${key}`);
        }
      }
    }
  });

  it("says which subcommand it does not know, and never starts one on --help", () => {
    expect(resolveCommand(["docs", "fly"])).toMatchObject({
      kind: "usage",
      code: 2,
      text: expect.stringContaining('no subcommand "fly"')
    });
    expect(resolveCommand(["runtime", "serve", "--help"])).toMatchObject({ kind: "usage" });
  });

  it("serves MCP for a bare `mokun mcp` and its options", () => {
    for (const args of [["mcp"], ["mcp", "--stdio"], ["mcp", "serve"]]) {
      expect(resolveCommand(args)).toMatchObject({ kind: "run", key: "mcp serve" });
    }
  });

  it("leaves a word that is no group alone", () => {
    expect(resolveCommand(["harbour"])).toBeUndefined();
  });

  it("has every command the top-level help names", () => {
    const named = [...COMMAND_USAGE.matchAll(/`mokun ([a-z]+)(?: ([a-z-]+))?/g)];
    expect(named.length).toBeGreaterThan(0);
    for (const [, group = "", sub] of named) {
      expect(terminalRequest([group]).kind).toBe("command");
      if (["exec", "doctor"].includes(group)) continue;
      expect(resolveCommand(sub ? [group, sub] : [group])).toMatchObject({ kind: "run" });
    }
  });
});
