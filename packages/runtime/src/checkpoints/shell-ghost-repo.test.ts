import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { projectStatePath } from "../project-state/project-state-dir.js";
import { gitDeadline } from "../platform/learned-exec.js";
import { resolveDeadline } from "../utils/learned-deadline.js";
import { ensureGhostRepo } from "./shell-ghost-repo.js";
import { runGit } from "./shell-ghost-git.js";

describe("ensureGhostRepo memo", () => {
  it("follows a folder that becomes a checkout and back", async () => {
    const root = makeTempDirSync("mokun-ghost-repo-");
    const standalone = await ensureGhostRepo(root);
    const alternates = path.join(standalone.gitDir, "objects", "info", "alternates");
    expect(existsSync(alternates)).toBe(false);

    execFileSync("git", ["init", "-q"], { cwd: root });
    await ensureGhostRepo(root);
    expect(readFileSync(alternates, "utf8")).toContain(path.join(".git", "objects"));

    rmSync(path.join(root, ".git"), { recursive: true, force: true });
    await ensureGhostRepo(root);
    expect(existsSync(alternates)).toBe(false);
  });

  it("leaves unchanged plumbing files untouched but repairs edited ones", async () => {
    const root = makeTempDirSync("mokun-ghost-repo-");
    const repo = await ensureGhostRepo(root);
    const attributes = path.join(repo.gitDir, "info", "attributes");
    const past = new Date(Date.now() - 60_000);
    utimesSync(attributes, past, past);
    const before = readFileSync(attributes, "utf8");

    await ensureGhostRepo(root);
    expect(Math.abs(statSync(attributes).mtimeMs - past.getTime())).toBeLessThan(2000);

    writeFileSync(attributes, "tampered\n");
    await ensureGhostRepo(root);
    expect(readFileSync(attributes, "utf8")).toBe(before);
  });

  it("keeps an existing checkout store when git cannot answer, then recovers", async () => {
    const root = makeTempDirSync("mokun-ghost-repo-");
    execFileSync("git", ["init", "-q"], { cwd: root });
    const ghostDir = projectStatePath(root, "ghost");
    mkdirSync(ghostDir, { recursive: true });
    const realRoot = realpathSync.native(root);
    writeFileSync(
      path.join(ghostDir, "layout.json"),
      JSON.stringify({ mode: "repo", workTree: realRoot, scope: "", hashedBytes: 0 })
    );
    const marker = path.join(ghostDir, "kept.marker");
    writeFileSync(marker, "snapshot");

    const head = path.join(root, ".git", "HEAD");
    const goodHead = readFileSync(head, "utf8");
    writeFileSync(head, "garbage\n");
    await expect(ensureGhostRepo(root)).rejects.toThrow(/inconclusive/);
    expect(existsSync(marker)).toBe(true);

    writeFileSync(head, goodHead);
    await ensureGhostRepo(root);
    expect(existsSync(marker)).toBe(true);
  });
});

describe("runGit learned deadline", () => {
  it("records each completed run under its class, the exit code notwithstanding", async () => {
    const learn = gitDeadline("ghost-test-version", 30_000, 60_000);
    const bounds = { floorMs: 30_000, ceilingMs: 60_000, priorMs: 30_000 };
    expect(resolveDeadline(learn.key, bounds)).toMatchObject({ basis: "prior", samples: 0 });

    const ok = await runGit(["--version"], { cwd: process.cwd(), learn });
    expect(ok.code).toBe(0);
    const bad = await runGit(["no-such-subcommand"], { cwd: process.cwd(), learn });
    expect(bad.code).not.toBe(0);

    expect(resolveDeadline(learn.key, bounds)).toMatchObject({ basis: "prior", samples: 2 });
  });
});
