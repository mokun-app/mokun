import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { planRelease } from "./release-plan.mjs";
import { VERSION_SITES } from "./version.mjs";

/** A made-up tree whose every version site holds `version`, except as `overrides` says. */
function tree(version, overrides = {}, notes = "Fixed things.") {
  const root = makeTempDirSync("release-plan-");
  for (const { file, kind } of VERSION_SITES) {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    const v = overrides[file] ?? version;
    const text = {
      package: JSON.stringify({ name: "x", version: v }),
      "npm-lock": JSON.stringify({
        name: "mokun",
        version: v,
        packages: { "": { name: "mokun", version: v } }
      }),
      "json-text": `{\n  "version": "${v}"\n}\n`,
      cargo: `[package]\nversion = "${v}"\n`,
      "cargo-lock": `[[package]]\nname = "mokun-tauri"\nversion = "${v}"\n`,
      xcode: `MARKETING_VERSION = ${v};\n`,
      "ts-const": `export const RELEASE_VERSION = "${v}";\n`
    }[kind];
    writeFileSync(full, text);
  }
  if (notes) {
    mkdirSync(path.join(root, "docs", "releases"), { recursive: true });
    writeFileSync(path.join(root, "docs", "releases", `${version}.md`), notes);
  }
  return root;
}

const env = { MOKUN_BUILD_NUMBER: "412" };

describe("planRelease", () => {
  it("reads version, build number and tag from the one source", () => {
    expect(planRelease({ root: tree("1.2.0"), env })).toEqual({
      version: "1.2.0",
      build: "412",
      tag: "v1.2.0"
    });
  });

  it("accepts the matching tag", () => {
    expect(planRelease({ root: tree("1.2.0"), env, tag: "v1.2.0" }).tag).toBe("v1.2.0");
  });

  it("refuses a tag that names another version", () => {
    expect(() => planRelease({ root: tree("1.2.0"), env, tag: "v1.3.0" })).toThrow(
      /does not match the release version 1.2.0/
    );
    expect(() => planRelease({ root: tree("1.2.0"), env, tag: "1.2.0" })).toThrow(
      /expected v1.2.0/
    );
  });

  it("stops a version that has no release notes before anything is built", () => {
    expect(() => planRelease({ root: tree("1.2.0", {}, null), env })).toThrow(
      /write docs\/releases\/1\.2\.0\.md/
    );
    expect(() => planRelease({ root: tree("1.2.0", {}, "\n"), env })).toThrow(/is empty/);
  });

  it("refuses a repository whose version sites disagree", () => {
    const root = tree("1.2.0", { "apps/tauri-gui/src-tauri/Cargo.toml": "1.1.0" });
    expect(() => planRelease({ root, env })).toThrow(/Cargo.toml: 1.1.0/);
  });
});
