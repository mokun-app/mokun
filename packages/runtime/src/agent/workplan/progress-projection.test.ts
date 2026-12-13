import { describe, expect, it } from "vitest";
import { hasProjectedBuildProgress, projectWorkplanStepStatuses } from "./progress-projection.js";
import type { WorkplanEpoch, WorkplanStep } from "./types.js";

function epoch(steps: WorkplanStep[]): WorkplanEpoch {
  return {
    id: "e1",
    goal: "build",
    openedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: "active",
    layout: [],
    conventions: [],
    steps,
    ...(steps[0]?.id ? { activeStepId: steps[0].id } : {})
  };
}

function step(partial: Partial<WorkplanStep> & Pick<WorkplanStep, "id" | "title">): WorkplanStep {
  return {
    requirements: [],
    status: "pending",
    notes: [],
    ...partial
  };
}

describe("projectWorkplanStepStatuses", () => {
  it("marks deps done from Cargo.lock without npm locks", () => {
    const e = epoch([
      step({ id: "deps", title: "Install dependencies", notes: ["deps"], status: "pending" })
    ]);
    const projected = projectWorkplanStepStatuses({
      epoch: e,
      workspaceRoot: "/tmp/rust-proj",
      pathExists: (rel) => rel === "Cargo.lock"
    });
    expect(projected.get("deps")).toBe("done");
  });

  it("marks scaffold done from Cargo.toml alone (Rust-only, no package.json)", () => {
    const e = epoch([
      step({ id: "scaffold", title: "Scaffold project", notes: ["foundation"], status: "pending" })
    ]);
    const projected = projectWorkplanStepStatuses({
      epoch: e,
      workspaceRoot: "/tmp/rust-proj",
      pathExists: (rel) => rel === "Cargo.toml"
    });
    expect(projected.get("scaffold")).toBe("done");
    expect(hasProjectedBuildProgress(e, projected)).toBe(true);
  });

  it("marks scaffold done from go.mod alone", () => {
    const e = epoch([
      step({ id: "scaffold", title: "Scaffold", notes: ["foundation"], status: "pending" })
    ]);
    const projected = projectWorkplanStepStatuses({
      epoch: e,
      workspaceRoot: "/tmp/go-proj",
      pathExists: (rel) => rel === "go.mod"
    });
    expect(projected.get("scaffold")).toBe("done");
  });

  it("never projects a cancelled step as done from disk evidence", () => {
    const e = epoch([
      step({ id: "scaffold", title: "Scaffold", notes: ["foundation"], status: "cancelled" })
    ]);
    const projected = projectWorkplanStepStatuses({
      epoch: e,
      workspaceRoot: "/tmp/go-proj",
      pathExists: () => true
    });
    expect(projected.get("scaffold")).toBe("cancelled");
  });

  it("keeps Node scaffold at active with only package.json", () => {
    const e = epoch([
      step({ id: "scaffold", title: "Scaffold", notes: ["foundation"], status: "pending" })
    ]);
    const projected = projectWorkplanStepStatuses({
      epoch: e,
      workspaceRoot: "/tmp/node-proj",
      pathExists: (rel) => rel === "package.json"
    });
    expect(projected.get("scaffold")).toBe("active");
  });

  it("marks Node scaffold done with package.json + tsconfig", () => {
    const e = epoch([
      step({ id: "scaffold", title: "Scaffold", notes: ["foundation"], status: "pending" })
    ]);
    const present = new Set(["package.json", "tsconfig.json"]);
    const projected = projectWorkplanStepStatuses({
      epoch: e,
      workspaceRoot: "/tmp/node-proj",
      pathExists: (rel) => present.has(rel)
    });
    expect(projected.get("scaffold")).toBe("done");
  });

  it("marks deps done from poetry.lock / go.sum / Gemfile.lock", () => {
    for (const lock of [
      "poetry.lock",
      "go.sum",
      "Gemfile.lock",
      "Package.resolved",
      "Pipfile.lock"
    ]) {
      const e = epoch([
        step({ id: "deps", title: "Install dependencies", notes: ["deps"], status: "pending" })
      ]);
      const projected = projectWorkplanStepStatuses({
        epoch: e,
        workspaceRoot: "/tmp/proj",
        pathExists: (rel) => rel === lock
      });
      expect(projected.get("deps"), lock).toBe("done");
    }
  });
});
