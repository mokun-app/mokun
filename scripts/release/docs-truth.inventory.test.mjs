/**
 * Phase 7 — documentation truth + high-cost platform/protocol claim pins.
 * Reuses release markdown/dependency scanners; does not mint a second link checker.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { mokunEnvReads } from "./product-source-rules.mjs";
import { listProductTsFiles } from "./product-source-scan.mjs";
import { parseSource } from "./source-ast.mjs";
import {
  scanCodeQualityDependencyRanges,
  scanCodeQualityMarkdownLinks
} from "./code-quality-repo-evidence.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RUNTIME_SRC = path.join(REPO_ROOT, "packages/runtime/src");
const OPEN_RANGE_BASELINE = path.join(
  REPO_ROOT,
  "scripts/release/open-dependency-range-baseline.json"
);

// Tracked paths present in the working tree: a deletion that is not staged yet
// is still listed by `git ls-files`, but a link to it is already broken.
function gitTrackedPaths() {
  return execFileSync("git", ["ls-files"], { cwd: REPO_ROOT, encoding: "utf8" })
    .trim()
    .split("\n")
    .filter((rel) => rel && existsSync(path.join(REPO_ROOT, rel)));
}

function readTracked(rel) {
  return readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

/** Names of the table rows of `docs/Environment.md` (`| \`MOKUN_X\` | … |`). */
export function documentedEnvNames(markdown) {
  return [...markdown.matchAll(/^\| `(MOKUN_[A-Z0-9_]+)`\s*\|/gm)].map((match) => match[1]);
}

/** `MOKUN_*` names the product TypeScript reads. */
function readEnvNames() {
  const names = new Set();
  for (const abs of listProductTsFiles(REPO_ROOT)) {
    const text = readFileSync(abs, "utf8");
    if (!text.includes("MOKUN_")) continue;
    for (const read of mokunEnvReads(parseSource(text, abs))) names.add(read.key);
  }
  return names;
}

describe("docs truth inventory (Phase 7)", () => {
  it("requires zero broken internal markdown links on tracked files", () => {
    const tracked = gitTrackedPaths();
    const files = tracked
      .filter((p) => p.endsWith(".md"))
      .map((p) => ({ path: p, content: readTracked(p) }));
    const docs = scanCodeQualityMarkdownLinks(files, tracked);
    expect(docs.brokenRelativeLinks).toEqual([]);
  });

  it("documents every MOKUN_* environment read in docs/Environment.md and nothing that is no longer read", () => {
    const documented = documentedEnvNames(readTracked("docs/Environment.md"));
    expect(new Set(documented).size, "a variable has two rows").toBe(documented.length);
    const read = readEnvNames();
    expect([...read].filter((name) => !documented.includes(name)).sort()).toEqual([]);
    expect(documented.filter((name) => !read.has(name)).sort()).toEqual([]);
  });

  it("reads documented environment names from a table row and from the source shapes", () => {
    expect(documentedEnvNames("| `MOKUN_A` | x | y |\n| Variable | a |\ntext `MOKUN_B`")).toEqual([
      "MOKUN_A"
    ]);
    const sf = parseSource(
      [
        "const a = process.env.MOKUN_ONE;",
        'const b = env["MOKUN_TWO"];',
        "const { MOKUN_THREE } = process.env;",
        'const c = envInt("MOKUN_FOUR");',
        'const FLAG_NAMES = ["MOKUN_FIVE"] as const;',
        'process.env.MOKUN_SIX = "1";',
        'const label = "MOKUN_DECK";',
        'const child = { MOKUN_SEVEN: "1" };'
      ].join("\n")
    );
    expect(mokunEnvReads(sf).map((read) => read.key)).toEqual([
      "MOKUN_ONE",
      "MOKUN_TWO",
      "MOKUN_THREE",
      "MOKUN_FOUR",
      "MOKUN_FIVE"
    ]);
  });

  it("pins Architecture state transport to patch-first + full fallback", () => {
    const text = readTracked("docs/Architecture.md");
    expect(text).toMatch(/patch-first/i);
    expect(text).toMatch(/statePatch/);
    expect(text).toMatch(/full.*fallback|fallback.*full/i);
    expect(text).not.toMatch(/broadcasts full AgentState snapshot on every store mutation/i);
  });

  it("pins Node and macOS platform floors to executable config", () => {
    const pkg = JSON.parse(readTracked("package.json"));
    expect(pkg.engines?.node).toMatch(/22/);

    // Development (devEngines), CI (.nvmrc) and the app run one Node release;
    // scripts/update-node-pin.mjs moves all three together.
    const bundled = JSON.parse(readTracked("scripts/bundle-dep-pin.json")).node.version.replace(
      /^v/,
      ""
    );
    expect(readTracked(".nvmrc").trim()).toBe(bundled);
    expect(pkg.devEngines?.runtime).toMatchObject({ name: "node", version: bundled });

    const pbx = readTracked("packages/swift-gui/Mokun.xcodeproj/project.pbxproj");
    expect(pbx).toMatch(/MACOSX_DEPLOYMENT_TARGET = 26\.0/);
    expect(pbx).toMatch(/ARCHS = arm64/);
  });

  it("checks Code-Map Where-to-look owner paths that name concrete modules", () => {
    const codeMap = readTracked("docs/Code-Map.md");
    const tableStart = codeMap.indexOf("## Where to look");
    expect(tableStart).toBeGreaterThan(-1);
    const section = codeMap.slice(tableStart);
    const missing = [];
    for (const match of section.matchAll(/`([^`]+)`/g)) {
      const token = match[1];
      if (!token || token.includes("*") || token.includes(" ")) continue;
      // Trackers are gitignored: check the pointer only where the folder exists.
      if (token.startsWith("docs/tracker/")) {
        const trackerDir = path.join(REPO_ROOT, "docs/tracker");
        if (existsSync(trackerDir) && !existsSync(path.join(REPO_ROOT, token))) missing.push(token);
        continue;
      }
      if (token.startsWith("docs/") && token.endsWith(".md")) {
        const abs = path.join(REPO_ROOT, token);
        if (!existsSync(abs)) missing.push(token);
        continue;
      }
      if (token.startsWith("packages/")) {
        const abs = path.join(REPO_ROOT, token);
        if (!existsSync(abs)) missing.push(token);
        continue;
      }
      if (
        /^(?:tools|agent|permissions|embeddings|retrieval|memory|mcp|chat|ipc|utils|settings|whiteboard|image)\//.test(
          token
        )
      ) {
        const abs = path.join(RUNTIME_SRC, token);
        if (!existsSync(abs)) missing.push(`packages/runtime/src/${token}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("keeps open-range no-new ratchet baseline committed", () => {
    expect(existsSync(OPEN_RANGE_BASELINE)).toBe(true);
    const baseline = JSON.parse(readFileSync(OPEN_RANGE_BASELINE, "utf8"));
    const tracked = gitTrackedPaths();
    const pkgFiles = tracked
      .filter((p) => /(?:^|\/)package\.json$/.test(p))
      .map((p) => ({ path: p, content: readTracked(p) }));
    const current = scanCodeQualityDependencyRanges(pkgFiles);
    const keys = current.openDirectRanges.map(
      (entry) => `${entry.file}::${entry.group}::${entry.name}`
    );
    const baselineSet = new Set(baseline.keys);
    const novel = keys.filter((key) => !baselineSet.has(key));
    expect(novel).toEqual([]);
    expect(keys.length).toBeLessThanOrEqual(baseline.keys.length);
  });

  it("flags maintainer trackers whose Status header claims complete while their phase table is still open", () => {
    const trackerDir = path.join(REPO_ROOT, "docs/tracker");
    const candidates = existsSync(trackerDir)
      ? readdirSync(trackerDir)
          .filter((name) => name.endsWith(".md"))
          .map((name) => `docs/tracker/${name}`)
      : [];
    const contradictions = [];
    for (const rel of candidates) {
      const abs = path.join(REPO_ROOT, rel);
      const text = readFileSync(abs, "utf8");
      const statusLine = text.split("\n").find((line) => line.startsWith("**Status:**"));
      if (!statusLine) continue;
      const claimsComplete =
        /\bcomplete\b/i.test(statusLine) &&
        !/not complete|remain open|still open/i.test(statusLine);
      if (!claimsComplete) continue;
      const openPhases = [...text.matchAll(/^\| [^|]* \| [^|]* \| \[ \] \|/gm)].map(
        (match) => match[0]
      );
      if (openPhases.length > 0) {
        contradictions.push(`${rel}: ${statusLine} vs ${openPhases.length} open phase-table rows`);
      }
    }
    expect(contradictions).toEqual([]);
  });
});
