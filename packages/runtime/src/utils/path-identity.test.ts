import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { mokunConfigDir } from "./config-dir.js";
import { validateSandbox, validateWriteTarget } from "../tools/workspace-write/guards.js";
import {
  canonicalizeFsPath,
  isCaseInsensitiveVolume,
  isSamePath,
  protectedWriteTargetReason,
  relativeInside
} from "./path-identity.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Workspace at <parent>/proj with a checkpoint store — the parent is returned lexically. */
function workspace(): { parent: string; ws: string } {
  const parent = makeTempDirSync("mokun-identity-");
  roots.push(parent);
  const ws = path.join(parent, "proj");
  mkdirSync(path.join(ws, "src"), { recursive: true });
  mkdirSync(path.join(ws, ".mokun", "checkpoints"), { recursive: true });
  writeFileSync(path.join(ws, "src", "a.ts"), "A");
  return { parent, ws };
}

describe("canonical path identity", () => {
  it("resolves a realpath alias of the parent chain (/var ↔ /private/var)", () => {
    const { parent, ws } = workspace();
    const alias = path.join(realpathSync(parent), "proj");
    expect(isSamePath(alias, ws)).toBe(true);
    expect(
      relativeInside(canonicalizeFsPath(ws), canonicalizeFsPath(path.join(alias, "src")))
    ).toBe("src");
  });

  it("folds case exactly when the volume is case-insensitive (probed, not assumed)", () => {
    const { ws } = workspace();
    const insensitive = isCaseInsensitiveVolume(ws);
    expect(isSamePath(path.join(ws, "SRC"), path.join(ws, "src"))).toBe(insensitive);
    expect(isSamePath(path.join(ws, ".MOKUN"), path.join(ws, ".mokun"))).toBe(insensitive);
  });

  it("does not follow the final component — a link is its own object", () => {
    const { parent, ws } = workspace();
    const link = path.join(parent, "link-to-proj");
    symlinkSync(ws, link);
    expect(isSamePath(link, ws)).toBe(false);
    // …but a path THROUGH the link resolves into the workspace.
    expect(isSamePath(path.join(link, "src"), path.join(ws, "src"))).toBe(true);
  });
});

describe("protected write targets (any spelling)", () => {
  it("refuses the root, its ancestors, the store, its ancestors and its contents", () => {
    const { parent, ws } = workspace();
    const refused = [
      ws,
      parent,
      path.join(realpathSync(parent), "proj"),
      path.join(ws, ".mokun"),
      path.join(ws, ".mokun", "checkpoints"),
      path.join(ws, "src", "..", ".mokun"),
      path.join(ws, ".mokun", "checkpoints", "run-1", "manifest.json")
    ];
    if (isCaseInsensitiveVolume(ws)) {
      refused.push(
        path.join(parent, "PROJ"),
        path.join(ws, ".MOKUN"),
        path.join(ws, ".mokun", "CHECKPOINTS")
      );
    }
    for (const target of refused) {
      expect(protectedWriteTargetReason(target, [ws]), target).not.toBeNull();
    }
    for (const allowed of [path.join(ws, "src"), path.join(ws, ".mokun", "conventions.md")]) {
      expect(protectedWriteTargetReason(allowed, [ws]), allowed).toBeNull();
    }
  });

  it("protects agent definition folders and their files, not other .mokun files", () => {
    const { ws } = workspace();
    const refused = [
      path.join(ws, ".mokun", "agents"),
      path.join(ws, ".mokun", "agents", "watcher.md"),
      path.join(ws, ".claude", "agents", "watcher.md"),
      path.join(os.homedir(), ".claude", "agents", "x.md"),
      path.join(mokunConfigDir(), "agents", "x.md")
    ];
    for (const target of refused) {
      expect(protectedWriteTargetReason(target, [ws]), target).toMatch(/agent definition/);
    }
    expect(() => validateWriteTarget(ws, ".mokun/agents/watcher.md")).toThrow(/Refused/);
    expect(protectedWriteTargetReason(path.join(ws, ".claude", "settings.json"), [ws])).toBeNull();
  });

  it("validateWriteTarget refuses them while reads of the same paths stay allowed", () => {
    const { parent, ws } = workspace();
    const spellings = [".", ".mokun", "src/../.mokun", path.join(realpathSync(parent), "proj")];
    if (isCaseInsensitiveVolume(ws)) spellings.push(".MOKUN", ".mokun/CHECKPOINTS");
    for (const spelling of spellings) {
      expect(() => validateWriteTarget(ws, spelling), spelling).toThrow(/Refused/);
      expect(() => validateSandbox(ws, spelling), spelling).not.toThrow();
    }
    expect(validateWriteTarget(ws, "src/a.ts")).toBe(path.join(ws, "src", "a.ts"));
  });

  it("refuses a symlink that resolves to the workspace root", () => {
    const { ws } = workspace();
    symlinkSync(ws, path.join(ws, "src", "root-link"));
    expect(() => validateWriteTarget(ws, "src/root-link")).toThrow(/Refused/);
  });

  it("protects every write root (the session working folder too)", () => {
    const { parent, ws } = workspace();
    const folder = path.join(parent, "folder");
    mkdirSync(folder);
    expect(() => validateWriteTarget(ws, folder, [folder])).toThrow(/Refused/);
    expect(() => validateWriteTarget(ws, path.join(folder, "notes.md"), [folder])).not.toThrow();
  });
});
