import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { notesArgs, releaseMappings } from "./build-windows-installer.mjs";

const RELEASE_CONFIG = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../src-tauri/tauri.release.conf.json", import.meta.url)),
    "utf8"
  )
);

describe("releaseMappings", () => {
  it("places the exe and every bundled resource where the Tauri bundle would", () => {
    const shell = makeTempDirSync("mokun-installer-maps-");
    for (const source of Object.keys(RELEASE_CONFIG.bundle.resources)) {
      mkdirSync(path.join(shell, source), { recursive: true });
    }
    const maps = releaseMappings(RELEASE_CONFIG, shell, "/build/mokun-tauri.exe");
    expect(maps[0]).toBe("/build/mokun-tauri.exe=Mokun.exe");
    expect(maps.slice(1)).toEqual(
      Object.entries(RELEASE_CONFIG.bundle.resources).map(
        ([source, dest]) => `${path.resolve(shell, source)}=${dest}`
      )
    );
    expect(maps.map((m) => m.split("=")[1])).toContain("runtime");
  });

  it("refuses a release whose resources were not staged", () => {
    const shell = makeTempDirSync("mokun-installer-maps-");
    expect(() => releaseMappings(RELEASE_CONFIG, shell, "mokun-tauri.exe")).toThrow(/not staged/);
  });
});

describe("notesArgs", () => {
  it("passes the version's notes file when it exists and nothing before it is written", () => {
    const root = makeTempDirSync("mokun-notes-");
    expect(notesArgs("9.9.9", root)).toEqual([]);
    mkdirSync(path.join(root, "docs", "releases"), { recursive: true });
    const file = path.join(root, "docs", "releases", "9.9.9.md");
    writeFileSync(file, "## Fixed\n\n- A thing\n");
    expect(notesArgs("9.9.9", root)).toEqual(["--notes", file]);
  });
});
