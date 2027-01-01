import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { readMokunPluginRegistry } from "../mokun-plugin-registry.js";
import { parseMarketplaceCatalog } from "./claude-marketplace-catalog.js";
import {
  addClaudeMarketplace,
  addDefaultMarketplaces,
  listClaudeMarketplaces,
  removeClaudeMarketplace,
  type MarketplaceOptions
} from "./claude-marketplaces.js";
import { installClaudePlugin, previewClaudePlugin } from "./claude-plugin-installer.js";
import { checkClaudePluginUpdates } from "./claude-plugin-updates.js";
import type { GitRunner } from "./github-repo-fetch.js";
import { clearRegistryCache } from "./registry-cache.js";

function write(file: string, content: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
}

const skill = (name: string, body = "Do it.") =>
  `---\nname: ${name}\ndescription: ${name}\n---\n${body}\n`;

/** Repositories by `owner/repo`, each with the commit its default branch is at. */
class FakeGitHub {
  readonly repos = new Map<string, { dir: string; commit: string }>();
  calls: string[] = [];

  repo(name: string): string {
    const dir = makeTempDirSync("mokun-market-repo-");
    this.repos.set(name, { dir, commit: "a".repeat(40) });
    return dir;
  }

  readonly git: GitRunner = async (args) => {
    this.calls.push(args[0]!);
    const address = args.find((arg) => arg.startsWith("https://github.com/"));
    const repo = this.repos.get(
      (address ?? "").replace("https://github.com/", "").replace(/\.git$/, "")
    );
    if (args[0] === "rev-parse") return `${this.last}\n`;
    if (!repo) throw new Error(`no such repository: ${args.join(" ")}`);
    if (args[0] === "ls-remote") {
      return `ref: refs/heads/main\tHEAD\n${repo.commit}\tHEAD\n${repo.commit}\trefs/heads/main\n`;
    }
    this.last = repo.commit;
    cpSync(repo.dir, args.at(-1)!, { recursive: true });
    return "";
  };
  private last = "";
}

function marketRepo(hub: FakeGitHub): string {
  const dir = hub.repo("acme/tools");
  write(path.join(dir, ".claude-plugin", "marketplace.json"), {
    name: "acme-tools",
    owner: { name: "Acme" },
    plugins: [
      { name: "notes", description: "Release notes", source: "./plugins/notes" },
      { name: "paper", source: "./", strict: false, skills: ["./skills/pdf"] },
      { name: "elsewhere", source: { source: "npm", package: "@acme/else" } }
    ]
  });
  write(path.join(dir, "plugins", "notes", ".claude-plugin", "plugin.json"), {
    name: "notes",
    version: "1.0.0"
  });
  write(path.join(dir, "plugins", "notes", "skills", "draft", "SKILL.md"), skill("draft"));
  write(path.join(dir, "skills", "pdf", "SKILL.md"), skill("pdf"));
  write(path.join(dir, "skills", "sheet", "SKILL.md"), skill("sheet"));
  return dir;
}

let hub: FakeGitHub;
let options: MarketplaceOptions;
const ADDRESS = "https://github.com/acme/tools";

beforeEach(() => {
  clearRegistryCache();
  hub = new FakeGitHub();
  options = { homeDir: makeTempDirSync("mokun-market-home-"), git: hub.git };
});

async function install(plugin: string) {
  const request = { url: "", marketplace: "acme-tools", plugin };
  const answer = await previewClaudePlugin(request, options);
  if (!("preview" in answer)) throw new Error("expected one plugin");
  const expectedDigest = answer.preview.digest;
  expect(await installClaudePlugin({ ...request, expectedDigest }, options)).toMatchObject({
    success: true
  });
  return answer.preview;
}

describe("parseMarketplaceCatalog", () => {
  it("gives every entry on GitHub the address it installs from", () => {
    const source = (value: unknown) =>
      parseMarketplaceCatalog(
        { name: "m", metadata: { pluginRoot: "./kits" }, plugins: [{ name: "p", source: value }] },
        { owner: "acme", repo: "tools", ref: "" }
      )?.plugins[0]?.url;
    const sha = "b".repeat(40);
    expect(source("./plugins/p")).toBe("https://github.com/acme/tools/tree/HEAD/plugins/p");
    expect(source("./")).toBe("https://github.com/acme/tools");
    expect(source("p")).toBe("https://github.com/acme/tools/tree/HEAD/kits/p");
    expect(source("../outside")).toBeUndefined();
    expect(source({ source: "github", repo: "zoo/kit" })).toBe("https://github.com/zoo/kit");
    expect(source({ source: "url", url: "https://github.com/zoo/kit.git", sha })).toBe(
      `https://github.com/zoo/kit/tree/${sha}`
    );
    expect(
      source({ source: "git-subdir", url: "https://github.com/zoo/kit", path: "a/b", ref: "v2" })
    ).toBe("https://github.com/zoo/kit/tree/v2/a/b");
    expect(source({ source: "url", url: "https://git.example.com/kit.git" })).toBeUndefined();
  });
});

describe("marketplaces", () => {
  it("lists Claude Code's and its own, and only removes its own", async () => {
    marketRepo(hub);
    const claude = path.join(options.homeDir, ".claude", "plugins");
    const copy = path.join(claude, "marketplaces", "claude-plugins-official");
    write(path.join(claude, "known_marketplaces.json"), {
      "claude-plugins-official": {
        source: { source: "github", repo: "zoo/official" },
        installLocation: copy
      }
    });
    write(path.join(copy, ".claude-plugin", "marketplace.json"), {
      name: "claude-plugins-official",
      plugins: [{ name: "kit", source: "./kit" }]
    });
    await addClaudeMarketplace(ADDRESS, options);

    const { marketplaces, suggested } = listClaudeMarketplaces(options.homeDir);
    expect(marketplaces.map(({ name, origin, repo }) => [name, origin, repo])).toEqual([
      ["claude-plugins-official", "claude-code", "zoo/official"],
      ["acme-tools", "mokun", "acme/tools"]
    ]);
    expect(suggested.map(({ name }) => name)).toEqual(["claude-community"]);
    expect(removeClaudeMarketplace(options.homeDir, "claude-plugins-official").success).toBe(false);
    expect(removeClaudeMarketplace(options.homeDir, "acme-tools").success).toBe(true);
  });

  it("lists the default ones unasked until the user takes one off", async () => {
    const dir = hub.repo("anthropics/claude-plugins-community");
    const catalog = { name: "claude-community", plugins: [{ name: "kit", source: "./kit" }] };
    write(path.join(dir, ".claude-plugin", "marketplace.json"), catalog);
    const names = () =>
      listClaudeMarketplaces(options.homeDir).marketplaces.map(({ name }) => name);

    // The other default does not answer; that keeps neither this one nor the next try away.
    expect(await addDefaultMarketplaces(options)).toEqual(["claude-community"]);
    expect(names()).toEqual(["claude-community"]);
    expect(await addDefaultMarketplaces(options)).toEqual([]);

    removeClaudeMarketplace(options.homeDir, "claude-community");
    expect(await addDefaultMarketplaces(options)).toEqual([]);
    const { suggested } = listClaudeMarketplaces(options.homeDir);
    expect(suggested.map(({ name }) => name)).toContain("claude-community");

    await addClaudeMarketplace("anthropics/claude-plugins-community", options);
    write(path.join(hub.repo("acme/tools"), ".claude-plugin", "marketplace.json"), {
      name: "orchard-tools",
      plugins: [{ name: "kit", source: "./kit" }]
    });
    await addClaudeMarketplace(ADDRESS, options);
    expect(names()).toEqual(["orchard-tools", "claude-community"]);
  });

  it("refuses a repository without a plugin list and a name that is taken", async () => {
    marketRepo(hub);
    hub.repo("acme/empty");
    await expect(addClaudeMarketplace("acme/empty", options)).rejects.toThrow(/no plugin list/);
    await addClaudeMarketplace(ADDRESS, options);
    write(path.join(hub.repo("zoo/copy"), ".claude-plugin", "marketplace.json"), {
      name: "acme-tools",
      plugins: []
    });
    await expect(addClaudeMarketplace("zoo/copy", options)).rejects.toThrow(/already named/);
  });

  it("installs an entry without a manifest with exactly the skills it lists", async () => {
    marketRepo(hub);
    await addClaudeMarketplace(ADDRESS, options);
    const preview = await install("paper");
    expect(preview.components.map(({ name }) => name)).toEqual(["pdf"]);
    const [record] = readMokunPluginRegistry(options.homeDir);
    expect(existsSync(path.join(record!.installPath, "skills", "sheet"))).toBe(false);
    expect(record?.source).toMatchObject({ marketplace: "acme-tools", plugin: "paper" });
  });
});

describe("an address with several plugins", () => {
  it("offers the marketplace's entries, each installable without keeping it", async () => {
    marketRepo(hub);
    const answer = await previewClaudePlugin({ url: ADDRESS }, options);
    if (!("choice" in answer)) throw new Error("expected a choice");
    expect(answer.choice.plugins.map(({ name }) => name)).toEqual(["notes", "paper", "elsewhere"]);
    const picked = await previewClaudePlugin(
      { url: "", marketplace: answer.choice.marketplace!, plugin: "notes" },
      options
    );
    expect("preview" in picked && picked.preview.version).toBe("1.0.0");
  });

  it("offers the folders that hold a plugin when there is no list", async () => {
    const dir = hub.repo("acme/two");
    for (const name of ["a", "b"]) {
      write(path.join(dir, name, ".claude-plugin", "plugin.json"), { name });
    }
    const answer = await previewClaudePlugin({ url: "acme/two" }, options);
    expect("choice" in answer && answer.choice).toEqual({
      repo: "acme/two",
      url: "acme/two",
      plugins: [
        { name: "a", url: "https://github.com/acme/two/tree/main/a" },
        { name: "b", url: "https://github.com/acme/two/tree/main/b" }
      ]
    });
  });
});

describe("updates", () => {
  it("names a newer version and what it changes, and stays quiet otherwise", async () => {
    const dir = marketRepo(hub);
    await addClaudeMarketplace(ADDRESS, options);
    await install("notes");
    expect((await checkClaudePluginUpdates({ ...options, refresh: true })).updates).toEqual([]);

    // The repository moves on without touching this plugin.
    hub.repos.get("acme/tools")!.commit = "b".repeat(40);
    expect((await checkClaudePluginUpdates({ ...options, refresh: true })).updates).toEqual([]);
    hub.calls = [];
    await checkClaudePluginUpdates({ ...options, refresh: true });
    expect(hub.calls).not.toContain("clone");

    const root = path.join(dir, "plugins", "notes");
    write(path.join(root, ".claude-plugin", "plugin.json"), { name: "notes", version: "1.1.0" });
    write(path.join(root, "skills", "draft", "SKILL.md"), skill("draft", "Do it well."));
    write(path.join(root, "skills", "polish", "SKILL.md"), skill("polish"));
    hub.repos.get("acme/tools")!.commit = "c".repeat(40);
    expect((await checkClaudePluginUpdates({ ...options, refresh: true })).updates).toEqual([
      { name: "notes", version: "1.1.0" }
    ]);
    const next = await install("notes");
    expect(next.existing).toMatchObject({
      version: "1.0.0",
      changes: {
        added: [{ kind: "skill", name: "polish" }],
        changed: [{ kind: "skill", name: "draft" }],
        removed: []
      }
    });
    expect((await checkClaudePluginUpdates(options)).updates).toEqual([]);
  });

  it("says which plugin could not be looked up", async () => {
    marketRepo(hub);
    await addClaudeMarketplace(ADDRESS, options);
    await install("notes");
    hub.repos.clear();
    const { updates, failed } = await checkClaudePluginUpdates({ ...options, refresh: true });
    expect(updates).toEqual([]);
    expect(failed.map(({ name }) => name)).toEqual(["notes"]);
  });
});
