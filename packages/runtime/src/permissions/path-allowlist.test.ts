import os from "node:os";
import { rm } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import {
  allowedPathEntriesForProject,
  buildPathAllowRules,
  loadAllowedPathEntries,
  pathAllowRuleId,
  rememberedProjectFor,
  saveAllowedPathEntries
} from "./path-allowlist.js";
import { PermissionPolicyEngine } from "./policy-engine.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("allowed write paths", () => {
  it("round-trips through the config dir and merges duplicates", async () => {
    const dir = await makeTempDir("mokun-write-paths-");
    try {
      expect(loadAllowedPathEntries(dir)).toEqual([]);
      saveAllowedPathEntries(dir, [
        { pathPrefix: "/Users/me/notes", access: "write" },
        { pathPrefix: "/Users/me/notes", access: "write" },
        { pathPrefix: "  ", access: "write" }
      ]);
      expect(loadAllowedPathEntries(dir)).toEqual([
        { pathPrefix: "/Users/me/notes", access: "write" }
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("strips trailing slashes so the folder itself still matches", async () => {
    // `PolicyRule.pathPrefix` is compared with `startsWith`; "/tmp/out/" would
    // never match the write to "/tmp/out/report.md".
    const dir = await makeTempDir("mokun-write-paths-");
    try {
      saveAllowedPathEntries(dir, [{ pathPrefix: "/tmp/out/", access: "write" }]);
      expect(loadAllowedPathEntries(dir)).toEqual([{ pathPrefix: "/tmp/out", access: "write" }]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("survives a corrupt file instead of losing the ability to write", async () => {
    const dir = await makeTempDir("mokun-write-paths-");
    try {
      const { writeFile } = await import("node:fs/promises");
      await writeFile(`${dir}/allowed-write-paths.json`, "{ not json");
      expect(loadAllowedPathEntries(dir)).toEqual([]);
      await writeFile(
        `${dir}/allowed-write-paths.json`,
        JSON.stringify({ allowedWritePaths: [1, null, "ok"] })
      );
      expect(loadAllowedPathEntries(dir)).toEqual([{ pathPrefix: "ok", access: "read" }]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("access-tagged path remembers", () => {
  it("round-trips entries and loads legacy bare strings as read consent", async () => {
    const dir = await makeTempDir("mokun-path-entries-");
    try {
      saveAllowedPathEntries(dir, [
        { pathPrefix: "/Users/me/notes", access: "write" },
        { pathPrefix: "/Users/me/reads", access: "read" }
      ]);
      expect(loadAllowedPathEntries(dir)).toEqual([
        { pathPrefix: "/Users/me/notes", access: "write" },
        { pathPrefix: "/Users/me/reads", access: "read" }
      ]);
      // v1 files load: a bare string never named its access, so it is read
      // consent only (fail closed — it must not become a write grant).
      const { writeFile } = await import("node:fs/promises");
      await writeFile(
        `${dir}/allowed-write-paths.json`,
        JSON.stringify({ schemaVersion: 1, allowedWritePaths: ["/tmp/legacy/"] })
      );
      expect(loadAllowedPathEntries(dir)).toEqual([{ pathPrefix: "/tmp/legacy", access: "read" }]);
      // An explicit v2 row for the same folder still wins.
      await writeFile(
        `${dir}/allowed-write-paths.json`,
        JSON.stringify({
          schemaVersion: 2,
          allowedWritePaths: ["/tmp/legacy", { path: "/tmp/legacy", access: "write" }]
        })
      );
      expect(loadAllowedPathEntries(dir)).toEqual([{ pathPrefix: "/tmp/legacy", access: "write" }]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps the stronger consent when one folder is remembered for both kinds", () => {
    const rules = buildPathAllowRules([
      { pathPrefix: "/tmp/both", access: "read" },
      { pathPrefix: "/tmp/both", access: "write" }
    ]);
    expect(rules).toEqual([
      {
        id: pathAllowRuleId("/tmp/both", "write"),
        decision: "allow",
        pathPrefix: "/tmp/both",
        access: "write"
      }
    ]);
  });

  it("scopes rules by access: a read remember never answers a write", () => {
    const engine = new PermissionPolicyEngine(
      buildPathAllowRules([{ pathPrefix: "/Users/me/reads", access: "read" }])
    );
    // The remembered read folder answers reads…
    expect(
      engine.evaluate({
        tool: "run_analysis",
        risk: "low",
        path: "/Users/me/reads/data.csv",
        access: "read"
      }).decision
    ).toBe("allow");
    // …but a write into it is still a question.
    expect(
      engine.evaluate({
        tool: "workspace_create",
        risk: "medium",
        path: "/Users/me/reads/new.md",
        access: "write"
      }).decision
    ).toBe("ask");
  });

  it("a write remember answers reads and writes", () => {
    const engine = new PermissionPolicyEngine(
      buildPathAllowRules([{ pathPrefix: "/Users/me/notes", access: "write" }])
    );
    expect(
      engine.evaluate({
        tool: "run_analysis",
        risk: "low",
        path: "/Users/me/notes/a.md",
        access: "read"
      }).decision
    ).toBe("allow");
    expect(
      engine.evaluate({
        tool: "workspace_create",
        risk: "medium",
        path: "/Users/me/notes/b.md",
        access: "write"
      }).decision
    ).toBe("allow");
  });
});

describe("path allow rules reach the engine", () => {
  it("turn an approved folder into an allow decision", () => {
    // The engine understood `pathPrefix` all along; before B4 nothing could
    // create such a rule, so the whole shape was unreachable.
    const engine = new PermissionPolicyEngine(
      buildPathAllowRules([{ pathPrefix: "/Users/me/notes", access: "write" }])
    );
    const inside = engine.evaluate({
      tool: "workspace_create",
      risk: "medium",
      path: "/Users/me/notes/report.md",
      access: "write"
    });
    expect(inside.decision).toBe("allow");
    expect(inside.matchedRuleId).toBe(pathAllowRuleId("/Users/me/notes"));

    // A different folder is still a question.
    expect(
      engine.evaluate({ tool: "workspace_create", risk: "medium", path: "/etc/hosts" }).decision
    ).toBe("ask");
  });

  it("counts from the next call once given, and no longer once taken back", async () => {
    const dir = await makeTempDir("mokun-path-live-");
    const engine = new PermissionPolicyEngine(() =>
      buildPathAllowRules(loadAllowedPathEntries(dir))
    );
    const decide = () =>
      engine.evaluate({
        tool: "workspace_create",
        risk: "medium",
        path: "/data/out/x",
        access: "write"
      }).decision;
    expect(decide()).toBe("ask");
    saveAllowedPathEntries(dir, [{ pathPrefix: "/data/out", access: "write" }]);
    expect(decide()).toBe("allow");
    saveAllowedPathEntries(dir, []);
    expect(decide()).toBe("ask");
  });

  it("keeps the project an answer was given in, and one entry per folder and project", async () => {
    const dir = await makeTempDir("mokun-path-project-");
    try {
      saveAllowedPathEntries(dir, [
        { pathPrefix: "/data/out", access: "write", project: "/p/alpha" },
        { pathPrefix: "/data/out", access: "write", project: "/p/beta" },
        { pathPrefix: "/data/out", access: "read", project: "/p/alpha" },
        { pathPrefix: "/data/out", access: "write" }
      ]);
      const entries = loadAllowedPathEntries(dir);
      expect(entries).toEqual([
        { pathPrefix: "/data/out", access: "write", project: "/p/alpha" },
        { pathPrefix: "/data/out", access: "write", project: "/p/beta" },
        { pathPrefix: "/data/out", access: "write" }
      ]);
      expect(allowedPathEntriesForProject(entries, "/p/beta")).toEqual([
        { pathPrefix: "/data/out", access: "write", project: "/p/beta" },
        { pathPrefix: "/data/out", access: "write" }
      ]);
      const ids = buildPathAllowRules(entries).map((rule) => rule.id);
      expect(new Set(ids).size).toBe(3);
      expect(pathAllowRuleId("/data/out", "write", "/p/alpha")).not.toBe(
        pathAllowRuleId("/data/out", "write")
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("remembered folder scope", () => {
  it("ties a project folder to its project and reads of the OS temp folder to none", () => {
    expect(rememberedProjectFor("/Users/me/notes", "read", "/Users/me/app")).toBe("/Users/me/app");
    expect(rememberedProjectFor("/tmp", "read", "/Users/me/app")).toBeUndefined();
    expect(rememberedProjectFor("/tmp/build-logs", "read", "/Users/me/app")).toBeUndefined();
    expect(rememberedProjectFor(os.tmpdir(), "read", "/Users/me/app")).toBeUndefined();
  });

  it("never widens write consent beyond the project", () => {
    expect(rememberedProjectFor("/tmp", "write", "/Users/me/app")).toBe("/Users/me/app");
    expect(rememberedProjectFor("/tmpfoo", "read", "/Users/me/app")).toBe("/Users/me/app");
  });
});
