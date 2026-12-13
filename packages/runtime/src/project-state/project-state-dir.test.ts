import { mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  ensureProjectStateDir,
  projectStateDir,
  projectStatePath,
  protectedWriteReason
} from "./project-state-dir.js";

describe("projectStateDir", () => {
  it("names one folder per project, whatever spelling reaches it", () => {
    const base = makeTempDirSync("mokun-state-dir-");
    const config = path.join(base, "config");
    const project = path.join(base, "project");
    mkdirSync(project);
    symlinkSync(project, path.join(base, "alias"));

    expect(projectStateDir(path.join(base, "alias"), config)).toBe(
      projectStateDir(project, config)
    );
    expect(projectStateDir(path.join(base, "other"), config)).not.toBe(
      projectStateDir(project, config)
    );
    expect(projectStatePath(project, "tmp", config)).toBe(
      path.join(projectStateDir(project, config), "tmp")
    );
  });

  it("is created only on request", () => {
    const base = makeTempDirSync("mokun-state-dir-");
    const config = path.join(base, "config");
    const project = path.join(base, "project");
    mkdirSync(project);

    expect(ensureProjectStateDir(project, config)).toBe(projectStateDir(project, config));
    expect(ensureProjectStateDir(project, config)).toBe(projectStateDir(project, config));
  });
});

describe("protectedWriteReason", () => {
  it("refuses the data folder's project state and what contains it", () => {
    const base = makeTempDirSync("mokun-state-dir-");
    const config = path.join(base, "config");
    const project = path.join(base, "project");
    mkdirSync(project);
    const state = ensureProjectStateDir(project, config);

    expect(
      protectedWriteReason(path.join(state, "checkpoints", "run-1"), [project], config)
    ).toMatch(/project state/);
    expect(protectedWriteReason(config, [project], config)).toMatch(/project state/);
    expect(protectedWriteReason(path.join(project, "src", "a.ts"), [project], config)).toBeNull();
  });
});
