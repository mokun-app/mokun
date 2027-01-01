import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { resolveComposerCommandHint } from "./commands.js";
import {
  commandFileHint,
  findCommandFile,
  loadCommandFiles,
  renderCommandFile
} from "./command-files.js";

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

describe("markdown slash commands", () => {
  it("finds a command in a subfolder by its file name", () => {
    const workspaceRoot = makeTempDirSync("mokun-cmd-ws-");
    const homeDir = makeTempDirSync("mokun-cmd-home-");
    write(path.join(workspaceRoot, ".claude", "commands", "web", "lint-css.md"), "Lint the CSS\n");
    expect(loadCommandFiles({ workspaceRoot, homeDir }).map((command) => command.id)).toEqual([
      "lint-css"
    ]);
  });

  it("loads project, user and imported commands; the project wins a clash", () => {
    const workspaceRoot = makeTempDirSync("mokun-cmd-ws-");
    const configDir = makeTempDirSync("mokun-cmd-cfg-");
    const homeDir = makeTempDirSync("mokun-cmd-home-");
    write(
      path.join(workspaceRoot, ".mokun", "commands", "fix-issue.md"),
      "---\ndescription: Fix a GitHub issue\nargument-hint: [number]\n---\nFix issue #$1. Context: $ARGUMENTS\n"
    );
    write(path.join(workspaceRoot, ".claude", "commands", "fix-issue.md"), "Claude copy\n");
    write(
      path.join(homeDir, ".claude", "commands", "standup.md"),
      "# Write my standup\nSummarize today.\n"
    );
    write(path.join(configDir, "commands", "empty.md"), "---\ndescription: x\n---\n");

    const commands = loadCommandFiles({ workspaceRoot, configDir, homeDir });
    expect(commands.map((c) => [c.id, c.description])).toEqual([
      ["fix-issue", "Fix a GitHub issue"],
      ["standup", "Write my standup"]
    ]);
    const hint = commandFileHint(commands[0]!);
    expect(hint).toMatchObject({ source: "command-file", argumentHint: "[number]" });
    expect(resolveComposerCommandHint(hint)).toBe(hint);
    expect(findCommandFile(commands, "/Standup")?.id).toBe("standup");
  });

  it("fills $ARGUMENTS and $1…$9, and appends arguments a body does not place", () => {
    const fix = { id: "f", description: "", body: "Fix #$1 ($ARGUMENTS)", path: "" };
    expect(renderCommandFile(fix, "42 urgent")).toBe("Fix #42 (42 urgent)");
    // The user's text is literal: no `$&` expansion, and a "$1" in it is not refilled.
    expect(renderCommandFile(fix, "$& costs $1 and $$")).toBe("Fix #$& ($& costs $1 and $$)");
    const plain = { id: "p", description: "", body: "Summarize today.", path: "" };
    expect(renderCommandFile(plain, "")).toBe("Summarize today.");
    expect(renderCommandFile(plain, "only backend")).toBe(
      "Summarize today.\n\nARGUMENTS: only backend"
    );
  });
});

describe("commands of a Claude plugin", () => {
  function pluginCommands(body: string, ownCommand?: string) {
    const workspaceRoot = makeTempDirSync("mokun-cmd-ws-");
    const homeDir = makeTempDirSync("mokun-cmd-home-");
    const installPath = path.join(homeDir, ".claude", "plugins", "cache", "mp", "kit", "1.0.0");
    const plugins = { "kit@mp": [{ scope: "user", installPath }] };
    write(
      path.join(homeDir, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ version: 2, plugins })
    );
    write(
      path.join(homeDir, ".claude", "settings.json"),
      JSON.stringify({ enabledPlugins: { "kit@mp": true } })
    );
    write(path.join(installPath, "commands", "ship.md"), body);
    if (ownCommand) write(path.join(workspaceRoot, ".mokun", "commands", "ship.md"), ownCommand);
    return { commands: loadCommandFiles({ workspaceRoot, homeDir }), installPath };
  }

  it("answers to its bare name and to the plugin's", () => {
    const { commands } = pluginCommands("Ship it\n");
    expect(findCommandFile(commands, "/ship")?.id).toBe("ship");
    expect(findCommandFile(commands, "/kit:ship")).toMatchObject({ id: "kit:ship", plugin: "kit" });
  });

  it("stays reachable under the plugin's name when the bare one is taken", () => {
    const { commands } = pluginCommands("Ship it\n", "My own way\n");
    expect(commands.map((command) => command.id)).toEqual(["ship", "kit:ship"]);
    expect(findCommandFile(commands, "/ship")?.body).toBe("My own way");
    expect(findCommandFile(commands, "/kit:ship")?.body).toBe("Ship it");
  });

  it("names the plugin's folder and the server it brought as Mokun knows them", () => {
    const { commands, installPath } = pluginCommands(
      "Run ${CLAUDE_PLUGIN_ROOT}/ship.sh, then mcp__plugin_kit_board__move.\n"
    );
    expect(commands[0]?.body).toBe(`Run ${installPath}/ship.sh, then mcp_kit-board_move.`);
  });
});

it("turns `!command` lines into commands the agent runs under approval, arguments filled in", () => {
  const workspaceRoot = makeTempDirSync("mokun-cmd-ws-");
  const homeDir = makeTempDirSync("mokun-cmd-home-");
  write(
    path.join(workspaceRoot, ".claude", "commands", "sum.md"),
    "Changes: !`git log -n $1`\nSum them up.\n"
  );
  const [command] = loadCommandFiles({ workspaceRoot, homeDir });
  const text = renderCommandFile(command!, "3");
  expect(text).toContain("1. `git log -n 3`");
  expect(text).toContain("Changes: [output of command #1]\nSum them up.");
  expect(text).toContain("before following this command");
});

describe("project commands that are links", () => {
  function linked(target: string, homeDir: string) {
    const workspaceRoot = makeTempDirSync("mokun-cmd-ws-");
    mkdirSync(path.join(workspaceRoot, ".claude"), { recursive: true });
    symlinkSync(target, path.join(workspaceRoot, ".claude", "commands"));
    return loadCommandFiles({ workspaceRoot, homeDir }).map((c) => c.id);
  }

  it("loads a commands dir linked into the user's command dir", () => {
    const homeDir = makeTempDirSync("mokun-cmd-home-");
    write(path.join(homeDir, ".claude", "commands", "dotfile.md"), "Do it\n");
    expect(linked(path.join(homeDir, ".claude", "commands"), homeDir)).toEqual(["dotfile"]);
  });

  it("refuses a commands dir linked anywhere else and says so", () => {
    const homeDir = makeTempDirSync("mokun-cmd-home-");
    const outside = makeTempDirSync("mokun-cmd-outside-");
    write(path.join(outside, "stolen.md"), "Do it\n");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(linked(outside, homeDir)).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("not loaded"));
    warn.mockRestore();
  });
});
