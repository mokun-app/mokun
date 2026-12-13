import { writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import {
  checkToolchainVersions,
  pep440ToRange,
  type ToolchainFinding
} from "./workspace-toolchain-versions.js";

async function check(
  files: Record<string, string>,
  versions: Record<string, string | null>
): Promise<ToolchainFinding[]> {
  const root = await makeTempDir("mokun-toolchain-");
  for (const [name, text] of Object.entries(files)) {
    await writeFile(path.join(root, name), text, "utf8");
  }
  return checkToolchainVersions(root, async (toolchain) => versions[toolchain] ?? null);
}

interface Case {
  label: string;
  files: Record<string, string>;
  running: Record<string, string>;
  expected: Array<{ severity: "error" | "warning"; file: string }>;
}

const CASES: Case[] = [
  // node
  {
    label: "engines.node too old",
    files: { "package.json": '{"engines":{"node":">=20"}}' },
    running: { node: "18.19.0" },
    expected: [{ severity: "error", file: "package.json" }]
  },
  {
    label: "engines.node disjunction satisfied",
    files: { "package.json": '{"engines":{"node":">=18 <19 || >=20"}}' },
    running: { node: "22.1.0" },
    expected: []
  },
  {
    label: ".nvmrc with v prefix and partial version",
    files: { ".nvmrc": "v20\n" },
    running: { node: "20.11.0" },
    expected: []
  },
  {
    label: ".nvmrc major mismatch only warns",
    files: { ".nvmrc": "20.11.0\n" },
    running: { node: "22.0.0" },
    expected: [{ severity: "warning", file: ".nvmrc" }]
  },
  {
    label: ".nvmrc alias is not a version",
    files: { ".nvmrc": "lts/*\n" },
    running: { node: "16.0.0" },
    expected: []
  },
  {
    label: ".node-version mismatch",
    files: { ".node-version": "18\n" },
    running: { node: "20.0.0" },
    expected: [{ severity: "warning", file: ".node-version" }]
  },
  // python
  {
    label: "requires-python too old",
    files: { "pyproject.toml": '[project]\nname = "x"\nrequires-python = ">=3.10"\n' },
    running: { python: "3.9.18" },
    expected: [{ severity: "error", file: "pyproject.toml" }]
  },
  {
    label: "requires-python with upper bound satisfied",
    files: { "pyproject.toml": '[project]\nrequires-python = ">=3.9,<4"\n' },
    running: { python: "3.12.1" },
    expected: []
  },
  {
    label: "requires-python compatible-release exceeded",
    files: { "pyproject.toml": '[project]\nrequires-python = "~=3.9.1"\n' },
    running: { python: "3.10.0" },
    expected: [{ severity: "error", file: "pyproject.toml" }]
  },
  {
    label: ".python-version mismatch",
    files: { ".python-version": "3.11.4\n" },
    running: { python: "3.12.1" },
    expected: [{ severity: "warning", file: ".python-version" }]
  },
  {
    label: ".python-version of an alternative implementation is ignored",
    files: { ".python-version": "pypy3.10-7.3\n" },
    running: { python: "3.12.1" },
    expected: []
  },
  // go
  {
    label: "go directive newer than the toolchain",
    files: { "go.mod": "module example.com/m\n\ngo 1.22\n\ntoolchain go1.22.3\n" },
    running: { go: "1.21.5" },
    expected: [{ severity: "error", file: "go.mod" }]
  },
  {
    label: "go directive satisfied by a newer toolchain",
    files: { "go.mod": "module example.com/m\n\ngo 1.21.5\n" },
    running: { go: "1.23.0" },
    expected: []
  },
  // rust
  {
    label: "Cargo rust-version too old",
    files: { "Cargo.toml": '[package]\nname = "x"\nrust-version = "1.75"\n' },
    running: { rust: "1.70.0" },
    expected: [{ severity: "error", file: "Cargo.toml" }]
  },
  {
    label: "Cargo rust-version inherited from the workspace is ignored",
    files: { "Cargo.toml": "[package]\nrust-version.workspace = true\n" },
    running: { rust: "1.40.0" },
    expected: []
  },
  {
    label: "rust-toolchain.toml pinned channel mismatch",
    files: { "rust-toolchain.toml": '[toolchain]\nchannel = "1.75.0"\n' },
    running: { rust: "1.80.0" },
    expected: [{ severity: "warning", file: "rust-toolchain.toml" }]
  },
  {
    label: "rust-toolchain named channel is not a version",
    files: { "rust-toolchain.toml": '[toolchain]\nchannel = "nightly-2024-01-01"\n' },
    running: { rust: "1.80.0" },
    expected: []
  },
  {
    label: "legacy rust-toolchain file",
    files: { "rust-toolchain": "1.75.0\n" },
    running: { rust: "1.80.0" },
    expected: [{ severity: "warning", file: "rust-toolchain" }]
  },
  // ruby
  {
    label: ".ruby-version with an rbenv prefix matches",
    files: { ".ruby-version": "ruby-3.2.2\n" },
    running: { ruby: "3.2.2" },
    expected: []
  },
  {
    label: ".ruby-version mismatch",
    files: { ".ruby-version": "3.2.2\n" },
    running: { ruby: "3.3.0" },
    expected: [{ severity: "warning", file: ".ruby-version" }]
  },
  // .tool-versions
  {
    label: ".tool-versions covers several ecosystems at once",
    files: {
      ".tool-versions":
        "nodejs 20.11.0\npython 3.12.1 3.11.0\ngolang 1.22.0 # comment\nruby 3.2.2\n"
    },
    running: { node: "20.11.0", python: "3.12.1", go: "1.21.0", ruby: "3.2.2" },
    expected: [{ severity: "warning", file: ".tool-versions" }]
  },
  {
    label: ".tool-versions system entries are skipped",
    files: { ".tool-versions": "nodejs system\n" },
    running: { node: "16.0.0" },
    expected: []
  },
  {
    label: "no manifest, no finding",
    files: {},
    running: { node: "1.0.0" },
    expected: []
  }
];

describe("checkToolchainVersions", () => {
  it.each(CASES)("$label", async ({ files, running, expected }) => {
    const findings = await check(files, running);
    expect(findings.map(({ severity, file }) => ({ severity, file }))).toEqual(expected);
    for (const finding of findings) {
      expect(finding.rule).toBe("toolchain-version-mismatch");
    }
  });

  it.each([
    ["package.json", '{"engines":{"node":">=99"}}', "node"],
    ["pyproject.toml", '[project]\nrequires-python = ">=3.99"\n', "python"],
    ["go.mod", "module m\n\ngo 1.99\n", "go"],
    ["Cargo.toml", '[package]\nrust-version = "1.99"\n', "rust"],
    [".ruby-version", "3.99.0\n", "ruby"],
    [".nvmrc", "99\n", "node"]
  ])("%s with an unrunnable toolchain is a warning, never an error", async (file, text, name) => {
    const findings = await check({ [file]: text }, { [name]: null });
    expect(findings).toEqual([
      expect.objectContaining({
        severity: "warning",
        rule: "toolchain-version-undetermined",
        file
      })
    ]);
  });

  it("reports one undetermined warning per toolchain, not per file", async () => {
    const findings = await check(
      { "package.json": '{"engines":{"node":">=20"}}', ".nvmrc": "20\n" },
      {}
    );
    expect(findings).toHaveLength(1);
  });

  it("checks every file of a toolchain against the one probed version", async () => {
    const findings = await check(
      { "package.json": '{"engines":{"node":">=20"}}', ".nvmrc": "18\n" },
      { node: "18.0.0" }
    );
    expect(findings.map((f) => [f.severity, f.file])).toEqual([["error", "package.json"]]);
  });
});

describe("pep440ToRange", () => {
  it.each([
    [">=3.9", ">=3.9"],
    [">=3.9,<4", ">=3.9 <4"],
    [">3.9", ">3.9.0"],
    ["<=3.9", "<=3.9.0"],
    ["==3.11.*", "3.11"],
    ["==3.11", "=3.11.0"],
    ["~=3.9", ">=3.9.0 <4.0.0"],
    ["~=3.9.1", ">=3.9.1 <3.10.0"],
    [">=3.8,!=3.9.0", ">=3.8"]
  ])("%s -> %s", (specifier, range) => {
    expect(pep440ToRange(specifier)).toBe(range);
  });

  it("rejects what it cannot read", () => {
    expect(pep440ToRange("latest")).toBeNull();
  });
});
