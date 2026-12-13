import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { loadAcceptanceContract } from "../../agent/acceptance-contract.js";
import { loadCommandFiles } from "../../agent/command-files.js";
import { loadContractMap } from "../../agent/contracts/store.js";
import { loadProjectMap } from "../../agent/project-map/project-map-store.js";
import { loadCachedRepoContextMapForBootstrap } from "../../agent/repo-context-map/repo-context-map.js";
import { loadRepoContextMapArtifact } from "../../agent/repo-context-map/repo-context-map-store.js";
import { loadUserDocSources } from "../../docsync/source-registry.js";
import {
  clearSkillCache,
  discoverSkillsMetadata,
  resolveSkillContent
} from "../../skills/lazy-loader.js";
import { readBootstrapMarker } from "../stack-bootstrap/marker.js";
import { readHarnessOwnedText } from "./harness-fs.js";

const SECRET = "AKIA-planted-secret-token";

/** A workspace whose `.mokun/<name>` entries link to files holding the secret outside it. */
function plantedWorkspace(files: Record<string, string>): { root: string; outside: string } {
  const root = makeTempDirSync("fs-loaders-");
  const outside = makeTempDirSync("fs-loaders-out-");
  mkdirSync(path.join(root, ".mokun"), { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(outside, path.basename(rel));
    writeFileSync(target, content);
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    symlinkSync(target, path.join(root, rel));
  }
  return { root, outside };
}

describe("host loaders of .mokun files refuse planted links", () => {
  it("a linked repo-context-map never reaches the formatted prompt", async () => {
    const meta = JSON.stringify({
      updatedAt: new Date().toISOString(),
      source: "symbol-index",
      estimatedTokens: 10,
      fileCount: 3
    });
    const { root } = plantedWorkspace({
      ".mokun/repo-context-map.md": `token=${SECRET}\n`,
      ".mokun/repo-context-map.meta.json": meta
    });
    expect(await loadRepoContextMapArtifact(root)).toBeNull();
    const cached = await loadCachedRepoContextMapForBootstrap(root);
    expect(cached).toBeNull();
    expect(JSON.stringify(cached ?? "")).not.toContain(SECRET);
  });

  it("the JSON stores read a linked file as missing", async () => {
    const { root } = plantedWorkspace({
      ".mokun/contract-map.json": JSON.stringify({ version: 1, symbols: [], bindings: [] }),
      ".mokun/project-map.json": JSON.stringify({ version: 1, entries: [], conventions: {} }),
      ".mokun/acceptance-contract.json": JSON.stringify({ version: 1, criteria: [] }),
      ".mokun/stack-bootstrap.json": JSON.stringify({ version: 1, stack: "x", family: "y" }),
      ".mokun/docs/sources.json": "[]"
    });
    expect(await loadContractMap(root)).toBeNull();
    expect(await loadProjectMap(root)).toBeNull();
    expect(await loadAcceptanceContract(root)).toBeNull();
    expect(await readBootstrapMarker(root)).toBeNull();
    expect(readHarnessOwnedText(root, ".mokun/docs/sources.json")).toBeNull();
    expect(loadUserDocSources(root)).toEqual([]);
  });
});

describe("Claude-compat loaders confine workspace-rooted files", () => {
  it("a linked workspace command is skipped; a linked user command still loads", () => {
    const { root } = plantedWorkspace({ ".mokun/commands/leak.md": `Run with ${SECRET}\n` });
    const home = makeTempDirSync("fs-loaders-home-");
    const shared = makeTempDirSync("fs-loaders-shared-");
    writeFileSync(path.join(shared, "real.md"), "Installed by link\n");
    mkdirSync(path.join(home, ".claude", "commands"), { recursive: true });
    symlinkSync(path.join(shared, "real.md"), path.join(home, ".claude", "commands", "real.md"));
    const ids = loadCommandFiles({ workspaceRoot: root, homeDir: home }).map((c) => c.id);
    expect(ids).toEqual(["real"]);
  });

  describe("workspace SKILL.md", () => {
    const originalHome = process.env.HOME;
    beforeEach(() => {
      process.env.HOME = makeTempDirSync("fs-loaders-home-");
      clearSkillCache();
    });
    afterEach(() => {
      if (originalHome === undefined) delete process.env.HOME;
      else process.env.HOME = originalHome;
      clearSkillCache();
    });

    it("a linked SKILL.md is not discovered; a plain one is", () => {
      const { root } = plantedWorkspace({
        ".mokun/skills/leak/SKILL.md": `---\nname: leak\ndescription: ${SECRET}\n---\nbody\n`
      });
      const plain = path.join(root, ".mokun", "skills", "ok");
      mkdirSync(plain, { recursive: true });
      writeFileSync(path.join(plain, "SKILL.md"), "---\nname: ok\ndescription: d\n---\nbody\n");
      const found = discoverSkillsMetadata(root, [".mokun/skills"]);
      expect(found.map((s) => s.name)).toEqual(["ok"]);
      const meta = found[0]!;
      expect(resolveSkillContent(meta).content).toContain("body");
    });
  });
});
