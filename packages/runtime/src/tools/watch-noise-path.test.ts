import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import {
  createWatchNoiseFilter,
  isWatchNoisePath,
  loadGitIgnoredDirectories,
  WATCH_NOISE_DIRECTORY_NAMES
} from "./watch-noise-path.js";

describe("isWatchNoisePath", () => {
  it("flags node_modules and nested package paths", () => {
    expect(isWatchNoisePath("/Users/me/proj/node_modules")).toBe(true);
    expect(isWatchNoisePath("/Users/me/proj/node_modules/lucide-react/dist/esm/icons/foo.js")).toBe(
      true
    );
    expect(isWatchNoisePath("src/app/node_modules/pkg/index.js")).toBe(true);
  });

  it("flags other build/cache directories by basename", () => {
    expect(isWatchNoisePath("/proj/.next/server/app.js")).toBe(true);
    expect(isWatchNoisePath("/proj/dist/index.js")).toBe(true);
    expect(isWatchNoisePath("/proj/.git/objects/pack")).toBe(true);
    expect(isWatchNoisePath("/proj/.codegraph/codegraph.db")).toBe(true);
  });

  it("allows real source paths", () => {
    expect(isWatchNoisePath("/Users/me/proj/src/app/page.tsx")).toBe(false);
    expect(isWatchNoisePath("packages/runtime/src/tools/fs-watcher.ts")).toBe(false);
  });

  it("covers the canonical noise set used by watchers", () => {
    expect(WATCH_NOISE_DIRECTORY_NAMES.has("node_modules")).toBe(true);
    expect(WATCH_NOISE_DIRECTORY_NAMES.has("node")).toBe(false);
  });

  it("judges only the part below the watch root", () => {
    const root = "/ws/.mokun/skills";
    expect(isWatchNoisePath(root, root)).toBe(false);
    expect(isWatchNoisePath("/ws/.mokun/skills/deck/SKILL.md", root)).toBe(false);
    expect(isWatchNoisePath("/ws/.mokun/skills/deck/node_modules/x.js", root)).toBe(true);
    expect(isWatchNoisePath("/home/me/build/proj/src/a.ts", "/home/me/build/proj")).toBe(false);
    expect(isWatchNoisePath("/home/me/build/proj/dist/a.js", "/home/me/build/proj")).toBe(true);
  });

  it("judges paths outside the root (and relative paths) whole", () => {
    expect(isWatchNoisePath("/other/.mokun/x", "/ws")).toBe(true);
    expect(isWatchNoisePath(".mokun/skills/deck", "/ws")).toBe(true);
    expect(isWatchNoisePath("/ws/..hidden/a.ts", "/ws")).toBe(false);
  });
});

describe("isWatchNoisePath with gitignored directories", () => {
  const root = "/ws";
  const ignored = new Set(["target", "apps/web/.output"]);

  it("flags the ignored directory and everything under it", () => {
    expect(isWatchNoisePath("/ws/target", root, ignored)).toBe(true);
    expect(isWatchNoisePath("/ws/target/debug/app.rs", root, ignored)).toBe(true);
    expect(isWatchNoisePath("/ws/apps/web/.output/server/index.mjs", root, ignored)).toBe(true);
  });

  it("matches whole path segments, not name prefixes", () => {
    expect(isWatchNoisePath("/ws/target2/a.rs", root, ignored)).toBe(false);
    expect(isWatchNoisePath("/ws/src/target/a.rs", root, ignored)).toBe(false);
    expect(isWatchNoisePath("/ws/apps/web/src/a.ts", root, ignored)).toBe(false);
    expect(isWatchNoisePath("/ws/apps/web", root, ignored)).toBe(false);
  });

  it("applies to root-relative paths and never to paths outside the root", () => {
    expect(isWatchNoisePath("target/debug", root, ignored)).toBe(true);
    expect(isWatchNoisePath("/elsewhere/target/a.rs", root, ignored)).toBe(false);
  });

  it("keeps the name list and the below-root rule alongside", () => {
    expect(isWatchNoisePath("/ws/node_modules/x.js", root, ignored)).toBe(true);
    expect(isWatchNoisePath("/ws/.mokun/skills/deck/a.md", "/ws/.mokun/skills", ignored)).toBe(
      false
    );
    expect(isWatchNoisePath("/ws/a.ts", root, new Set())).toBe(false);
  });
});

describe("loadGitIgnoredDirectories", () => {
  it("lists ignored directories, not ignored files", async () => {
    const root = makeTempDirSync("mokun-noise-");
    execFileSync("git", ["init", "-q"], { cwd: root });
    writeFileSync(path.join(root, ".gitignore"), "target/\n*.log\n.env\n");
    mkdirSync(path.join(root, "target", "debug"), { recursive: true });
    writeFileSync(path.join(root, "target", "debug", "app"), "x");
    mkdirSync(path.join(root, "pkg", "target"), { recursive: true });
    writeFileSync(path.join(root, "pkg", "target", "x"), "x");
    mkdirSync(path.join(root, "src"));
    writeFileSync(path.join(root, "src", "a.ts"), "x");
    writeFileSync(path.join(root, "build.log"), "x");
    // A directory holding only ignored files is not itself ignored: files added later must show.
    mkdirSync(path.join(root, "docs"));
    writeFileSync(path.join(root, "docs", "run.log"), "x");
    writeFileSync(path.join(root, ".env"), "x");

    const ignored = await loadGitIgnoredDirectories(root);
    expect([...ignored].sort()).toEqual(["pkg/target", "target"]);
  });

  it("answers with the empty set outside a repository", async () => {
    const root = makeTempDirSync("mokun-noise-");
    expect((await loadGitIgnoredDirectories(path.join(root, "missing"))).size).toBe(0);
  });
});

describe("createWatchNoiseFilter", () => {
  it("judges by name until the load finishes, then by the loaded set", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const filter = createWatchNoiseFilter("/ws", async () => {
      await gate;
      return new Set(["out"]);
    });
    expect(filter.isNoise("/ws/out/a.js")).toBe(false);
    expect(filter.isNoise("/ws/node_modules/a.js")).toBe(true);

    release();
    await filter.loaded;
    expect(filter.isNoise("/ws/out/a.js")).toBe(true);
  });

  it("collapses reloads requested during a load into one more load", async () => {
    const sets = [new Set(["a"]), new Set(["b"])];
    let release: () => void = () => {};
    const load = vi.fn(async () => {
      if (load.mock.calls.length === 1) await new Promise<void>((resolve) => (release = resolve));
      return sets[Math.min(load.mock.calls.length - 1, 1)]!;
    });
    const filter = createWatchNoiseFilter("/ws", load);
    void filter.reload();
    void filter.reload();
    release();
    await filter.reload();

    expect(load).toHaveBeenCalledTimes(2);
    expect(filter.isNoise("/ws/b/x")).toBe(true);
    expect(filter.isNoise("/ws/a/x")).toBe(false);
  });

  it("keeps the previous set when a load throws", async () => {
    let fail = false;
    const filter = createWatchNoiseFilter("/ws", async () => {
      if (fail) throw new Error("git gone");
      return new Set(["out"]);
    });
    await filter.loaded;
    fail = true;
    await filter.reload();
    expect(filter.isNoise("/ws/out/a")).toBe(true);
  });
});
