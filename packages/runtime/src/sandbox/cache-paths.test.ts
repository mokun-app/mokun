import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ensureCacheRootParents,
  missingCacheRootParents,
  resolveToolchainCachePaths,
  systemSpelledTempPath,
  overlapsDeferredExecution,
  resolveDeferredExecutionPaths,
  resolveDeferredWriteDenials
} from "./cache-paths.js";
import { buildSeatbeltProfile } from "./profile-generator.js";

const home = "/Users/dev";
const deferred = (extra: Parameters<typeof resolveDeferredExecutionPaths>[0] = {}) =>
  resolveDeferredExecutionPaths({
    homeDir: home,
    platform: "darwin",
    pathEnv: `/opt/tools/bin:${home}/.local/bin:relative/bin:/usr/bin`,
    zdotdir: "",
    ...extra
  });

describe("places that run later outside the sandbox", () => {
  it.each([
    ["a shell startup file", `${home}/.zshrc`],
    ["another shell's startup file", `${home}/.bash_profile`],
    ["fish's config folder", `${home}/.config/fish`],
    ["a file inside it", `${home}/.config/fish/conf.d/x.fish`],
    ["git's config folder", `${home}/.config/git`],
    ["git's global config file", `${home}/.gitconfig`],
    ["a launch agent folder", `${home}/Library/LaunchAgents`],
    ["the system launch daemons", "/Library/LaunchDaemons"],
    ["a PATH directory", `${home}/.local/bin`],
    ["a system PATH directory", "/opt/tools/bin"],
    ["the ssh folder", `${home}/.ssh`],
    ["the home folder, which holds all of them", home],
    ["the folder above the home", "/Users"],
    ["a folder that holds a PATH directory", `${home}/.local`],
    ["a folder that holds the launch agents", `${home}/Library`],
    ["a folder that holds fish and git config", `${home}/.config`]
  ])("%s is excluded", (_name, root) => {
    expect(overlapsDeferredExecution(root, deferred())).toBe(true);
  });

  it.each([
    ["a project folder", `${home}/projects/notes`],
    ["a sibling of a startup file", `${home}/notes.txt`],
    ["a cache folder", `${home}/.cache/uv`],
    ["an unrelated config folder", `${home}/.config/Code`],
    ["a relative PATH entry is not a place", `${home}/relative/bin`],
    ["a data volume", "/Volumes/Backup/notes"]
  ])("%s stays writable", (_name, root) => {
    expect(overlapsDeferredExecution(root, deferred())).toBe(false);
  });

  it("follows ZDOTDIR for zsh's startup files", () => {
    const zdot = "/Users/dev/dotfiles/zsh";
    expect(overlapsDeferredExecution(path.join(zdot, ".zshrc"), deferred({ zdotdir: zdot }))).toBe(
      true
    );
    expect(overlapsDeferredExecution(zdot, deferred())).toBe(false);
  });

  it("uses the XDG autostart and systemd user folders on Linux", () => {
    const linux = deferred({ platform: "linux" });
    expect(overlapsDeferredExecution(`${home}/.config/autostart`, linux)).toBe(true);
    expect(overlapsDeferredExecution(`${home}/.config/systemd/user`, linux)).toBe(true);
    expect(overlapsDeferredExecution(`${home}/Library/LaunchAgents`, linux)).toBe(false);
  });

  it("covers the Linux locations a desktop session runs commands from", () => {
    const linux = deferred({ platform: "linux" });
    for (const place of [
      ".local/share/applications",
      ".local/share/kservices5",
      ".local/share/systemd/user",
      ".local/share/gnome-shell/extensions",
      ".config/plasma-workspace/env",
      ".config/plasma-workspace/shutdown",
      ".config/autostart-scripts"
    ]) {
      expect(overlapsDeferredExecution(`${home}/${place}/x`, linux), place).toBe(true);
    }
    expect(overlapsDeferredExecution(`${home}/.local/share/projects/app`, linux)).toBe(false);
  });
});

describe("write denials inside a broad write root", () => {
  const input = {
    homeDir: home,
    platform: "darwin" as const,
    pathEnv: `${home}/.local/bin`,
    zdotdir: ""
  };

  it("carves startup files, launch agents and PATH dirs out of a home-wide root", () => {
    const denied = resolveDeferredWriteDenials([home], input);
    expect(denied).toEqual(
      expect.arrayContaining([
        `${home}/.zshrc`,
        `${home}/.gitconfig`,
        `${home}/Library/LaunchAgents`,
        `${home}/.local/bin`
      ])
    );
  });

  it("covers a root that only holds the launch agents", () => {
    expect(resolveDeferredWriteDenials([`${home}/Library`], input)).toContain(
      `${home}/Library/LaunchAgents`
    );
  });

  it("leaves an ordinary project writable, PATH entries inside it included", () => {
    const project = `${home}/projects/app`;
    expect(
      resolveDeferredWriteDenials([project], { ...input, pathEnv: `${project}/node_modules/.bin` })
    ).toEqual([]);
  });
});

describe("macOS and cross-platform default caches", () => {
  const roots = resolveToolchainCachePaths(home);

  it.each([
    "Library/Caches/go-build",
    "Library/pnpm/store",
    "Library/Caches/CocoaPods",
    "Library/Caches/org.swift.swiftpm",
    ".cache/clang/ModuleCache",
    ".gradle/.tmp",
    ".gradle/workers",
    "Library/Caches/node-gyp",
    ".cache/node-gyp",
    "Library/Caches/pypoetry/cache",
    "Library/Caches/pypoetry/artifacts",
    ".cache/pypoetry/cache"
  ])("lists %s", (suffix) => {
    expect(roots).toContain(path.join(home, suffix));
  });

  it("keeps closed what the user's shell or the host runs", () => {
    const closed = [
      "Library/pnpm",
      "Library/pnpm/bin",
      "Library/org.swift.swiftpm",
      ".cocoapods",
      ".cocoapods/repos",
      "Library/Caches/pypoetry",
      "Library/Caches/pypoetry/virtualenvs",
      ".cache/node/corepack",
      ".local/share/uv/python",
      "Library/Caches/ms-playwright",
      ".gem",
      ".bundle"
    ].map((suffix) => path.join(home, suffix));
    for (const dir of closed) {
      expect(
        roots.some((root) => root === dir || dir.startsWith(`${root}${path.sep}`)),
        dir
      ).toBe(false);
    }
  });
});

describe("Windows default caches", () => {
  const roots = resolveToolchainCachePaths(home);
  const local = ["AppData", "Local"];

  it.each([
    ["npm-cache"],
    ["pnpm", "store"],
    ["Yarn", "Cache"],
    ["pip", "Cache"],
    ["uv", "cache"],
    ["go-build"],
    ["NuGet", "v3-cache"],
    ["node-gyp", "Cache"],
    ["pypoetry", "Cache", "cache"],
    ["deno"]
  ])("lists %s under LocalAppData", (...parts) => {
    expect(roots).toContain(path.join(home, ...local, ...parts));
  });

  it("keeps closed what the user's shell runs from LocalAppData", () => {
    const closed = [
      ["pnpm"],
      ["pnpm", "bin"],
      ["Yarn", "Data"],
      ["NuGet", "plugins-cache"],
      ["pypoetry", "Cache", "virtualenvs"],
      ["Programs"],
      ["R", "win-library"]
    ].map((parts) => path.join(home, ...local, ...parts));
    for (const dir of closed) {
      expect(
        roots.some((root) => root === dir || dir.startsWith(`${root}${path.sep}`)),
        dir
      ).toBe(false);
    }
  });
});

describe("temp paths in the shell's environment", () => {
  it("spells a canonical temp path the way the system names its temp root", () => {
    const real = fs.realpathSync(makeTempDirSync("mokun-real-tmp-"));
    const parent = fs.realpathSync(makeTempDirSync("mokun-tmp-link-"));
    const link = path.join(parent, "T");
    fs.symlinkSync(real, link);
    const socketDir = path.join(real, "cdq-0123456789");
    expect(systemSpelledTempPath(socketDir, link)).toBe(path.join(link, "cdq-0123456789"));
    expect(systemSpelledTempPath(real, link)).toBe(link);
  });

  it("leaves a path outside the temp roots as it is", () => {
    const real = fs.realpathSync(makeTempDirSync("mokun-real-tmp-"));
    expect(systemSpelledTempPath("/opt/elsewhere/cdq-1", real)).toBe("/opt/elsewhere/cdq-1");
    expect(systemSpelledTempPath(path.join(real, "x"), real)).toBe(path.join(real, "x"));
  });
});

describe("missing parents of cache roots", () => {
  it("creates them inside a cache base, never a toolchain home elsewhere", () => {
    const cold = fs.realpathSync(makeTempDirSync("mokun-cold-home-"));
    fs.mkdirSync(path.join(cold, "Library", "Caches"), { recursive: true });
    const missing = missingCacheRootParents(cold);
    expect(missing).toContain(path.join(cold, ".cache"));
    expect(missing).toContain(path.join(cold, ".cache", "clang"));
    expect(missing).toContain(path.join(cold, "Library", "Caches", "pypoetry"));
    for (const home of [".cargo", ".gradle", ".rustup", ".local", "go", ".bun"])
      expect(missing).not.toContain(path.join(cold, home));
    ensureCacheRootParents(cold);
    expect(fs.statSync(path.join(cold, ".cache", "clang")).isDirectory()).toBe(true);
    expect(fs.existsSync(path.join(cold, ".cache", "clang", "ModuleCache"))).toBe(false);
    expect(fs.existsSync(path.join(cold, ".cargo"))).toBe(false);
    expect(missingCacheRootParents(cold)).toEqual([]);
  });
});

const sandboxExecWorks =
  process.platform === "darwin" &&
  spawnSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "/usr/bin/true"])
    .status === 0;

describe.skipIf(!sandboxExecWorks)("a real sandbox-exec run", () => {
  // The denied sibling folder shows no temp rule covers this home: only the cache rule opens it.
  let fakeHome: string | undefined;
  afterEach(() => {
    vi.unstubAllEnvs();
    if (fakeHome) fs.rmSync(fakeHome, { recursive: true, force: true });
    fakeHome = undefined;
  });

  function writeAs(target: string): number | null {
    vi.stubEnv("HOME", fakeHome!);
    const profile = buildSeatbeltProfile({
      workspaceRoot: path.join(fakeHome!, "ws"),
      fullNetwork: false
    });
    const r = spawnSync("/usr/bin/sandbox-exec", [
      "-p",
      profile,
      "/bin/sh",
      "-c",
      `mkdir -p "${path.dirname(target)}" && echo x > "${target}"`
    ]);
    return r.status;
  }

  it("writes the Go build cache and the pnpm store but not the pnpm global bin", () => {
    fakeHome = fs.realpathSync(makeTempDirSync("mokun-cache-home-"));
    fs.mkdirSync(path.join(fakeHome, "ws"));
    // The folders a real machine already has; only the cache roots below them are writable.
    for (const dir of ["Caches", "pnpm"])
      fs.mkdirSync(path.join(fakeHome, "Library", dir), { recursive: true });
    expect(writeAs(path.join(fakeHome, "Library", "Caches", "go-build", "ab", "entry"))).toBe(0);
    expect(writeAs(path.join(fakeHome, "Library", "pnpm", "store", "v11", "index"))).toBe(0);
    expect(writeAs(path.join(fakeHome, "Library", "pnpm", "bin", "tool"))).not.toBe(0);
  });

  it("lets a compiler fill a cold module cache once its parents exist", () => {
    fakeHome = fs.realpathSync(makeTempDirSync("mokun-cache-home-"));
    fs.mkdirSync(path.join(fakeHome, "ws"));
    const module = path.join(fakeHome, ".cache", "clang", "ModuleCache", "Swift-X.swiftmodule");
    expect(writeAs(module)).not.toBe(0);
    ensureCacheRootParents(fakeHome);
    expect(writeAs(module)).toBe(0);
  });
});
