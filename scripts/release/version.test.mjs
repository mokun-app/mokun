import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { buildNumber } from "./build-number.mjs";
import {
  VERSION_SITES,
  nextVersion,
  parseReleaseVersion,
  readSite,
  setReleaseVersion,
  versionMismatches,
  writeSite
} from "./version.mjs";

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** A made-up tree with one file of every kind, all at `version`. */
function sampleTexts(version) {
  return {
    package: json({
      name: "@mokun/host",
      version,
      devEngines: { runtime: { name: "node", version: "26.0.0" } },
      dependencies: { "@mokun/core": version, "left-pad": "1.3.0" }
    }),
    "npm-lock": json({
      name: "mokun",
      version,
      lockfileVersion: 3,
      packages: {
        "": { name: "mokun", version },
        "packages/core": { name: "@mokun/core", version },
        "packages/host": { name: "@mokun/host", version, dependencies: { "@mokun/core": version } },
        "node_modules/@mokun/core": { resolved: "packages/core", link: true },
        "node_modules/left-pad": { version: "1.3.0" }
      }
    }),
    "json-text": `{\n  "productName": "Mokun",\n  "version": "${version}",\n  "bundle": { "active": true }\n}\n`,
    cargo: `[package]\nname = "mokun-tauri"\nversion = "${version}"\n\n[dependencies]\nserde = { version = "1" }\n`,
    "cargo-lock": `[[package]]\nname = "mokun-tauri"\nversion = "${version}"\n\n[[package]]\nname = "serde"\nversion = "1.0.230"\n`,
    xcode: `\t\t\t\tMARKETING_VERSION = ${version};\n\t\t\t\tPRODUCT_NAME = Mokun;\n\t\t\t\tMARKETING_VERSION = ${version};\n`,
    "ts-const": `/** The release. */\nexport const RELEASE_VERSION = "${version}";\n`
  };
}

describe("parseReleaseVersion", () => {
  it("takes major.minor.patch only", () => {
    expect(parseReleaseVersion("1.12.0")).toEqual([1, 12, 0]);
    for (const bad of ["1.0", "v1.0.0", "1.0.0-beta.1", "01.0.0", "1.0.0.4"]) {
      expect(() => parseReleaseVersion(bad)).toThrow(/major\.minor\.patch/);
    }
  });
});

describe("nextVersion", () => {
  it("bumps one part and resets the lower ones", () => {
    expect(nextVersion("1.4.2", "patch")).toBe("1.4.3");
    expect(nextVersion("1.4.2", "minor")).toBe("1.5.0");
    expect(nextVersion("1.4.2", "major")).toBe("2.0.0");
  });

  it("takes an explicit version that does not go back", () => {
    expect(nextVersion("1.4.2", "1.10.0")).toBe("1.10.0");
    expect(nextVersion("1.4.2", "1.4.2")).toBe("1.4.2");
    expect(() => nextVersion("1.4.2", "1.3.9")).toThrow(/lower/);
  });
});

describe("readSite / writeSite", () => {
  const before = sampleTexts("0.4.0");
  const after = sampleTexts("0.5.0");

  for (const kind of Object.keys(before)) {
    it(`rewrites only the release version in a ${kind} file`, () => {
      expect(readSite(kind, before[kind]).every((v) => v === "0.4.0")).toBe(true);
      expect(writeSite(kind, before[kind], "0.5.0")).toBe(after[kind]);
    });
  }

  it("leaves foreign versions and file: links alone", () => {
    const pkg = JSON.parse(
      writeSite(
        "package",
        json({ version: "0.4.0", dependencies: { "@mokun/core": "file:packages/core" } }),
        "0.5.0"
      )
    );
    expect(pkg.dependencies["@mokun/core"]).toBe("file:packages/core");
    const lock = JSON.parse(writeSite("npm-lock", before["npm-lock"], "0.5.0"));
    expect(lock.packages["node_modules/left-pad"].version).toBe("1.3.0");
    expect(writeSite("cargo-lock", before["cargo-lock"], "0.5.0")).toContain('version = "1.0.230"');
  });
});

describe("setReleaseVersion", () => {
  it("writes every site and leaves no mismatch", () => {
    const root = makeTempDirSync("mokun-version-");
    const texts = sampleTexts("0.4.0");
    for (const { file, kind } of VERSION_SITES) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), texts[kind]);
    }
    writeFileSync(path.join(root, "packages/core/package.json"), json({ version: "0.3.9" }));
    expect(versionMismatches(root).map((m) => m.file)).toEqual(["packages/core/package.json"]);

    const changed = setReleaseVersion("0.5.0", root);

    expect(changed).toHaveLength(VERSION_SITES.length);
    expect(versionMismatches(root)).toEqual([]);
    expect(readFileSync(path.join(root, "package.json"), "utf8")).toContain('"0.5.0"');
  });
});

describe("buildNumber", () => {
  const git = (shallow, count) => (args) =>
    args[0] === "rev-parse" ? String(shallow) : String(count);

  it("counts the commits on HEAD", () => {
    expect(buildNumber({ env: {}, git: git(false, 412) })).toBe("412");
  });

  it("refuses a shallow clone instead of returning build 1", () => {
    expect(() => buildNumber({ env: {}, git: git(true, 1) })).toThrow(/shallow/);
  });

  it("takes a positive integer override", () => {
    expect(buildNumber({ env: { MOKUN_BUILD_NUMBER: "77" }, git: git(true, 1) })).toBe("77");
    expect(() => buildNumber({ env: { MOKUN_BUILD_NUMBER: "7a" }, git: git(false, 1) })).toThrow(
      /positive integer/
    );
  });
});
