import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { prepareDesignSystemSetup } from "./design-sources-setup.js";
import {
  designSourceGitRunner,
  fetchDesignSource,
  parseDesignSourceUrl
} from "./design-sources.js";
import { FIG_SAMPLE_STRUCTURE } from "./fixtures/figma/build-fig.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd,
    encoding: "utf8"
  });

/** A local repository standing in for github.com/acme/brand — no network. */
function localRepo(capBytes = 1024 * 1024) {
  const repo = makeTempDirSync("mokun-design-source-repo-");
  git(repo, "init", "-q", "-b", "main");
  mkdirSync(path.join(repo, "tokens"), { recursive: true });
  writeFileSync(path.join(repo, "tokens", "tokens.css"), ":root { --accent: #2563EB; }\n");
  writeFileSync(path.join(repo, "README.md"), "# Brand\n");
  symlinkSync("/etc/hosts", path.join(repo, "tokens", "link"));
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "brand");
  const remote = "https://github.com/acme/brand.git";
  const runner = designSourceGitRunner({
    capBytes,
    rewrite: (arg) => (arg === remote ? `file://${repo}` : arg)
  });
  return { repo, runner };
}

describe("parseDesignSourceUrl", () => {
  it("accepts GitHub repository and tree URLs only", () => {
    expect(parseDesignSourceUrl("https://github.com/acme/brand")?.url).toBe(
      "https://github.com/acme/brand"
    );
    expect(parseDesignSourceUrl("https://github.com/acme/brand.git/")?.url).toBe(
      "https://github.com/acme/brand"
    );
    expect(parseDesignSourceUrl("https://github.com/acme/brand/tree/main/tokens")?.url).toBe(
      "https://github.com/acme/brand/tree/main/tokens"
    );
    for (const bad of [
      "http://github.com/acme/brand",
      "https://gitlab.com/acme/brand",
      "https://user:pw@github.com/acme/brand",
      "https://github.com/acme/brand/pulls",
      "https://github.com/acme/brand/blob/main/a.css",
      "https://github.com/acme/brand/tree/../x",
      "acme/brand",
      "file:///etc"
    ]) {
      expect(parseDesignSourceUrl(bad), bad).toBeNull();
    }
  });
});

describe("fetchDesignSource (local repository, no network)", () => {
  it("fetches a folder of a branch into the config dir, symlinks as plain files", async () => {
    const configDir = makeTempDirSync("mokun-design-source-config-");
    const { runner } = localRepo();
    const result = await fetchDesignSource("https://github.com/acme/brand/tree/main/tokens", {
      configDir,
      git: runner
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { source } = result;
    expect(source.path.startsWith(path.join(configDir, "design-sources"))).toBe(true);
    expect(source).toMatchObject({ ref: "main", dir: "tokens" });
    expect(readFileSync(path.join(source.path, "tokens.css"), "utf8")).toContain("--accent");
    expect(lstatSync(path.join(source.path, "link")).isSymbolicLink()).toBe(false);
    expect(existsSync(path.join(source.path, ".git"))).toBe(false);

    // Refresh = fetch again: the same folder, replaced.
    writeFileSync(path.join(source.path, "stale.txt"), "old");
    const again = await fetchDesignSource("https://github.com/acme/brand/tree/main/tokens", {
      configDir,
      git: runner
    });
    expect(again.ok && again.source.path).toBe(source.path);
    expect(existsSync(path.join(source.path, "stale.txt"))).toBe(false);
  });

  it("refuses a repository past the size cap and other hosts", async () => {
    const configDir = makeTempDirSync("mokun-design-source-config-");
    const { runner } = localRepo(16);
    const result = await fetchDesignSource("https://github.com/acme/brand", {
      configDir,
      git: runner,
      capBytes: 16
    });
    expect(result).toEqual({
      ok: false,
      code: "repo_too_large",
      error: "The repository is larger than the size limit."
    });
    const other = await fetchDesignSource("http://example.com/acme/brand", { configDir });
    expect(other).toMatchObject({ ok: false, code: "url_invalid" });
  });

  it("answers a malformed percent escape with an error result instead of throwing", async () => {
    const configDir = makeTempDirSync("mokun-design-source-config-");
    const result = await fetchDesignSource("https://github.com/acme/brand/tree/main/%E0%A4%A", {
      configDir
    });
    expect(result.ok).toBe(false);
  });
});

describe("prepareDesignSystemSetup", () => {
  it("turns repos, folders, .fig files and assets into a brief, read-only paths and files", async () => {
    const configDir = makeTempDirSync("mokun-design-source-config-");
    const { runner } = localRepo();
    const folder = makeTempDirSync("mokun-design-source-folder-");
    const logo = path.join(folder, "logo.svg");
    writeFileSync(logo, "<svg/>");
    const result = await prepareDesignSystemSetup(
      {
        name: "Acme",
        blurb: "Acme makes rockets.",
        notes: "Keep the orange.",
        githubUrls: ["https://github.com/acme/brand", "https://gitlab.com/x/y"],
        folders: [folder, path.join(folder, "missing")],
        figFiles: [FIG_SAMPLE_STRUCTURE],
        assetFiles: [logo]
      },
      { configDir, git: runner }
    );
    expect(result.success).toBe(true);
    expect(result.readOnlyPaths).toHaveLength(3);
    const figDraft = result.readOnlyPaths[2]!;
    expect(existsSync(path.join(figDraft, "tokens.css"))).toBe(true);
    expect(existsSync(path.join(figDraft, "assets", "sketch.png"))).toBe(true);
    expect(result.files.map((file) => path.basename(file))).toEqual([
      expect.stringMatching(/-tokens\.css$/),
      expect.stringMatching(/-figma\.md$/),
      expect.stringMatching(/-thumbnail\.png$/),
      "logo.svg"
    ]);
    expect(result.brief).toContain("Set up the design system for Acme.");
    expect(result.brief).toContain("Acme makes rockets.");
    expect(result.brief).toContain("GitHub repository https://github.com/acme/brand (branch main");
    expect(result.brief).toContain('Figma file "structure"');
    expect(result.brief).toContain("Keep the orange.");
    expect(result.warnings.some((warning) => warning.startsWith("https://gitlab.com/x/y"))).toBe(
      true
    );
    expect(result.warnings.some((warning) => warning.includes("missing"))).toBe(true);
  });

  it("reads the same .fig twice at once and leaves no staging folder behind", async () => {
    const configDir = makeTempDirSync("mokun-design-source-config-");
    const input = { name: "Acme", figFiles: [FIG_SAMPLE_STRUCTURE] };
    const [first, second] = await Promise.all([
      prepareDesignSystemSetup(input, { configDir }),
      prepareDesignSystemSetup(input, { configDir })
    ]);
    expect(first.success && second.success).toBe(true);
    expect(first.warnings.filter((warning) => warning.includes("ENOENT"))).toEqual([]);
    expect(second.warnings.filter((warning) => warning.includes("ENOENT"))).toEqual([]);
    const figmaDir = path.join(configDir, "design-sources", "figma");
    expect(readdirSync(figmaDir).filter((name) => name.startsWith("."))).toEqual([]);
  });

  it("requires a name", async () => {
    const result = await prepareDesignSystemSetup(
      { name: " " },
      { configDir: makeTempDirSync("mokun-design-source-config-") }
    );
    expect(result).toMatchObject({ success: false, code: "name_required", error: "Enter a name." });
  });
});
