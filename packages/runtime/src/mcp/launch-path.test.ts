import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { expandMcpLaunchPath, launchNamedFolders, resolveMcpLaunchCwd } from "./launch-path.js";

const root = path.resolve("/work/demo-project");

describe("expandMcpLaunchPath", () => {
  it("resolves explicit relative spellings against the workspace", () => {
    expect(expandMcpLaunchPath(".", root)).toBe(root);
    expect(expandMcpLaunchPath("./x", root)).toBe(path.join(root, "x"));
    expect(expandMcpLaunchPath("../x", root)).toBe(path.resolve(root, "../x"));
  });

  it("resolves the value of a --flag=./x argument and keeps the flag", () => {
    expect(expandMcpLaunchPath("--root=./x", root)).toBe(`--root=${path.join(root, "x")}`);
    expect(expandMcpLaunchPath("-r=../y", root)).toBe(`-r=${path.resolve(root, "../y")}`);
  });

  it("leaves bare words, scoped packages, numbers and flag values alone", () => {
    for (const word of [
      "src",
      "@scope/pkg",
      "mcp-server-x",
      "3000",
      "--port=3000",
      "--mode=fast"
    ]) {
      expect(expandMcpLaunchPath(word, root)).toBe(word);
    }
  });

  it("expands the workspace token", () => {
    expect(expandMcpLaunchPath("${workspaceFolder}/a", root)).toBe(`${root}/a`);
  });
});

describe("resolveMcpLaunchCwd", () => {
  it("is undefined without cwd or the switch", () => {
    expect(resolveMcpLaunchCwd({}, root)).toBeUndefined();
    expect(resolveMcpLaunchCwd({ startInProject: false }, root)).toBeUndefined();
  });

  it("resolves a relative cwd against the workspace", () => {
    expect(resolveMcpLaunchCwd({ cwd: "." }, root)).toBe(root);
    expect(resolveMcpLaunchCwd({ cwd: "tools" }, root)).toBe(path.join(root, "tools"));
    expect(resolveMcpLaunchCwd({ cwd: "/abs/dir" }, root)).toBe(path.resolve("/abs/dir"));
  });

  it("starts in the workspace with the switch, and an explicit cwd wins", () => {
    expect(resolveMcpLaunchCwd({ startInProject: true }, root)).toBe(root);
    expect(resolveMcpLaunchCwd({ startInProject: true, cwd: "sub" }, root)).toBe(
      path.join(root, "sub")
    );
  });
});

describe("launchNamedFolders", () => {
  const notes = path.resolve("/data/demo-notes");
  const config = path.resolve("/data/demo-notes/settings.json");
  const isDir = (candidate: string): boolean => candidate === notes;

  it("keeps absolute arguments and --flag= values that are directories", () => {
    expect(launchNamedFolders(["-y", "@scope/server-files", notes], isDir)).toEqual([notes]);
    expect(launchNamedFolders([`--root=${notes}`], isDir)).toEqual([notes]);
  });

  it("drops files, missing paths, relative words and duplicates", () => {
    expect(
      launchNamedFolders([config, path.resolve("/data/missing"), "src", notes, notes], isDir)
    ).toEqual([notes]);
  });

  it("expands a ~ argument against the home folder", () => {
    const home = path.join(os.homedir(), "demo-notes");
    expect(launchNamedFolders(["~/demo-notes"], (candidate) => candidate === home)).toEqual([home]);
  });
});
