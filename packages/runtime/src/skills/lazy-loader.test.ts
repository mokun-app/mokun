import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearSkillCache, discoverSkillsMetadata, resolveSkillContent } from "./lazy-loader.js";
import { SkillService } from "./service.js";
import { makeTempDirSync } from "@mokun/core/test-support";

/** Ids of the skills a user installed, sorted: the app's own (`builtin`) are always there. */
const installedIds = (metas: ReadonlyArray<{ id: string; source?: string }>) =>
  metas
    .filter((m) => m.source !== "builtin")
    .map((m) => m.id)
    .sort();

function tmp(prefix: string): string {
  return makeTempDirSync(prefix);
}

function skill(dir: string, name: string): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: d\n---\nbody\n`);
  return dir;
}

describe("discoverSkillsMetadata with a fixture HOME", () => {
  const originalHome = process.env.HOME;
  let home: string;
  let project: string;

  beforeEach(() => {
    home = tmp("mokun-lazy-home-");
    project = tmp("mokun-lazy-proj-");
    process.env.HOME = home;
    clearSkillCache();
  });

  afterEach(() => {
    process.env.HOME = originalHome;
    clearSkillCache();
  });

  function installPlugin(name: string, skills: Record<string, string>): string {
    const installPath = path.join(home, ".claude", "plugins", "cache", "mp", name, "1.0.0");
    for (const [dir, display] of Object.entries(skills)) {
      skill(path.join(installPath, "skills", dir), display);
    }
    return installPath;
  }

  /** Claude Code writes `"<plugin>@<marketplace>": true` for every enabled install. */
  function enablePlugins(...keys: string[]): void {
    mkdirSync(path.join(home, ".claude"), { recursive: true });
    writeFileSync(
      path.join(home, ".claude", "settings.json"),
      JSON.stringify({ enabledPlugins: Object.fromEntries(keys.map((k) => [k, true])) })
    );
  }

  it("ignores marketplace catalogs and namespaces installed plugin skills", () => {
    skill(
      path.join(
        home,
        ".claude",
        "plugins",
        "marketplaces",
        "mp",
        "plugins",
        "ex",
        "skills",
        "example-skill"
      ),
      "example-skill"
    );
    const a = installPlugin("alpha", { lint: "Lint" });
    const b = installPlugin("beta", { lint: "Lint" });
    writeFileSync(
      path.join(home, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({
        version: 2,
        plugins: {
          "alpha@mp": [{ scope: "user", installPath: a }],
          "beta@mp": [{ scope: "user", installPath: b }]
        }
      })
    );
    enablePlugins("alpha@mp", "beta@mp");

    const found = discoverSkillsMetadata(project, [".claude/skills"]);
    expect(installedIds(found)).toEqual(["alpha:lint", "beta:lint"]);
    expect(found.find((m) => m.id === "alpha:lint")?.pluginRoot).toBe(a);
  });

  it("adds the bundled design pack as a read-only builtin layer a user skill overrides", () => {
    const pack = tmp("mokun-design-pack-");
    writeFileSync(path.join(pack, "index.json"), "{}");
    skill(path.join(pack, "skills", "design-deck"), "design-deck");
    skill(path.join(pack, "skills", "design-website"), "design-website");
    skill(path.join(project, ".mokun", "skills", "design-website"), "design-website");
    const previous = process.env.MOKUN_DESIGN_PACK_DIR;
    process.env.MOKUN_DESIGN_PACK_DIR = pack;
    try {
      const found = discoverSkillsMetadata(project, [".mokun/skills"]);
      expect(found.find((m) => m.id === "design-deck")?.source).toBe("builtin");
      expect(found.filter((m) => m.id === "design-website").map((m) => m.source)).toEqual([
        "project"
      ]);
    } finally {
      if (previous === undefined) delete process.env.MOKUN_DESIGN_PACK_DIR;
      else process.env.MOKUN_DESIGN_PACK_DIR = previous;
    }
  });

  it("discovers a symlinked user skill with a directory-derived id", () => {
    const real = skill(path.join(tmp("mokun-lazy-src-"), "hook-development"), "Hook Development");
    mkdirSync(path.join(home, ".claude", "skills"), { recursive: true });
    symlinkSync(real, path.join(home, ".claude", "skills", "hook-development"));

    const [meta] = discoverSkillsMetadata(project, []);
    expect(meta?.id).toBe("hook-development");
    expect(meta?.name).toBe("Hook Development");
    expect(meta?.legacyIds).toEqual(["hook development"]);
  });

  it("keeps a legacy-disabled skill disabled and exposes the plugin root to tools", () => {
    skill(path.join(home, ".claude", "skills", "hook-development"), "Hook Development");
    const installPath = installPlugin("tools", { lint: "lint" });
    writeFileSync(
      path.join(home, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ version: 2, plugins: { "tools@mp": [{ scope: "user", installPath }] } })
    );
    enablePlugins("tools@mp");

    const service = new SkillService(
      {
        enabled: true,
        tokenBudget: 10_000,
        maxSkillsPerTurn: 5,
        discoveryDirs: []
      },
      project
    ).discover();

    expect(service.loadSkill("lint").skillId).toBe("tools:lint");
    expect(service.getActiveSkillPaths()).toEqual([
      {
        id: "tools:lint",
        name: "lint",
        legacyIds: ["lint"],
        sourceDir: path.join(installPath, "skills", "lint"),
        source: "global",
        pluginRoot: installPath
      }
    ]);
  });

  it("keeps the same plugin from two marketplaces under qualified ids", () => {
    const a = installPlugin("tools", { lint: "lint" });
    const b = path.join(home, ".claude", "plugins", "cache", "mp2", "tools", "1.0.0");
    skill(path.join(b, "skills", "lint"), "lint");
    writeFileSync(
      path.join(home, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({
        version: 2,
        plugins: {
          "tools@mp": [{ scope: "user", installPath: a }],
          "tools@mp2": [{ scope: "user", installPath: b }]
        }
      })
    );
    enablePlugins("tools@mp", "tools@mp2");

    const found = discoverSkillsMetadata(project, []).filter((m) => m.source !== "builtin");
    expect(installedIds(found)).toEqual(["tools@mp2:lint", "tools@mp:lint"]);
    // The pre-qualification id stays an alias, so `/tools:lint` reports ambiguity.
    expect(found.every((m) => m.legacyIds?.includes("tools:lint"))).toBe(true);
  });

  it("keeps same-id skills on disjoint surfaces and resolves the one on the current surface", () => {
    skill(path.join(project, ".mokun", "skills-chat", "deck"), "Chat Deck");
    skill(path.join(project, ".mokun", "skills-code", "deck"), "Code Deck");
    skill(path.join(project, ".mokun", "skills", "notes"), "Notes A");
    skill(path.join(project, "skills", "notes"), "Notes B");

    const found = discoverSkillsMetadata(project, [
      ".mokun/skills",
      ".mokun/skills-chat",
      ".mokun/skills-code",
      "skills"
    ]);
    expect(found.filter((m) => m.id === "deck").map((m) => m.name)).toEqual([
      "Chat Deck",
      "Code Deck"
    ]);
    // Overlapping surfaces still dedupe: discovery order wins.
    expect(found.filter((m) => m.id === "notes").map((m) => m.name)).toEqual(["Notes A"]);

    const settings = {
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: [".mokun/skills", ".mokun/skills-chat", ".mokun/skills-code", "skills"]
    };
    for (const surface of ["chat", "code"] as const) {
      const service = new SkillService({ ...settings }, project).discover().setSurfaceMode(surface);
      const expected = surface === "chat" ? "Chat Deck" : "Code Deck";
      expect(
        service
          .listMeta()
          .filter((s) => s.id === "deck")
          .map((s) => s.name)
      ).toEqual([expected]);
      expect(service.getById("deck")?.name).toBe(expected);
      expect(service.loadSkill("deck").skillName).toBe(expected);
      expect(service.listCatalogEntries().filter((e) => e.id === "deck")).toHaveLength(1);
      expect(service.getActiveSkillSnapshots()).toEqual([{ id: "deck", name: expected }]);
    }
  });

  it("rediscovery must clear the 2 s discovery cache before discovering", () => {
    const settings = {
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: [".mokun/skills"]
    };
    const service = new SkillService(settings, project).discover();
    expect(installedIds(service.listMeta())).toEqual([]);
    skill(path.join(project, ".mokun", "skills", "fresh"), "Fresh");

    // discover() then clearCache() (the old watcher order) serves the cached scan.
    service.discover().clearCache();
    expect(installedIds(service.listMeta())).toEqual([]);
    service.clearCache();
    service.discover();
    expect(installedIds(service.listMeta())).toEqual(["fresh"]);
  });
});

describe("the injected file map follows in-package links", () => {
  const originalHome = process.env.HOME;
  afterEach(() => {
    process.env.HOME = originalHome;
    clearSkillCache();
  });

  function assetPaths(project: string): string[] {
    const [meta] = discoverSkillsMetadata(project, ["pkg"]);
    return resolveSkillContent(meta!)
      .assetFiles.map((a) => a.relativePath)
      .sort();
  }

  it("lists a file link and a folder link that stay inside the package, and nothing that leaves it", () => {
    process.env.HOME = tmp("mokun-lazy-home-");
    clearSkillCache();
    const project = tmp("mokun-lazy-links-");
    const dir = skill(path.join(project, "pkg", "linked"), "Linked");
    const outside = tmp("mokun-lazy-outside-");
    writeFileSync(path.join(outside, "secret.md"), "outside");
    mkdirSync(path.join(dir, "references"), { recursive: true });
    writeFileSync(path.join(dir, "references", "a.md"), "A");
    symlinkSync(path.join(dir, "references", "a.md"), path.join(dir, "alias.md"));
    symlinkSync("references", path.join(dir, "refs"));
    symlinkSync(path.join(outside, "secret.md"), path.join(dir, "leak.md"));
    symlinkSync(outside, path.join(dir, "leak-dir"));
    symlinkSync(".", path.join(dir, "references", "self"));
    symlinkSync("..", path.join(dir, "references", "up"));

    expect(assetPaths(project)).toEqual([
      "alias.md",
      "references/a.md",
      "references/self/a.md",
      "refs/a.md"
    ]);
  });
});
