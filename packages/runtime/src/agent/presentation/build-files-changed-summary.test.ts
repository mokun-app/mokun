import { describe, expect, it } from "vitest";
import { buildFilesChangedSummary, withDiffCounts } from "./build-files-changed-summary.js";
import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";

function step(over: Partial<TurnStepSnapshot>): TurnStepSnapshot {
  return {
    id: "s",
    kind: "tool",
    phase: "completed",
    title: "t",
    summary: "",
    icon: "tool",
    ...over
  };
}

describe("withDiffCounts", () => {
  it("flags writes and git diffs, nothing else", () => {
    const steps = withDiffCounts([
      step({ id: "a", icon: "write", toolName: "workspace_replace", additions: 3, deletions: 1 }),
      step({ id: "b", toolName: "git_diff", additions: 5 }),
      step({ id: "c", icon: "read", toolName: "workspace_read", additions: 9 }),
      step({ id: "d", kind: "thinking", icon: "write" })
    ]);
    expect(steps.map((s) => s.countsInDiff === true)).toEqual([true, true, false, false]);
  });

  it("is idempotent, keeps untouched steps and clears a stale flag", () => {
    const read = step({ id: "r", icon: "read" });
    const once = withDiffCounts([read, step({ id: "w", icon: "write" })]);
    expect(once[0]).toBe(read);
    expect(withDiffCounts(once)[1]).toBe(once[1]);
    const stale = withDiffCounts([{ ...read, countsInDiff: true }]);
    expect(stale[0]).not.toHaveProperty("countsInDiff");
  });

  it("does not take a message to another chat or a question to the user for a file", () => {
    const steps = [
      step({ icon: "write", toolName: "session", subtitle: "Heads-up: I switched the branch" }),
      step({ icon: "write", toolName: "request_user_input", subtitle: "Which port?" })
    ];
    expect(buildFilesChangedSummary(steps)).toBeUndefined();
    expect(withDiffCounts(steps)).toEqual(steps);
  });

  it("agrees with the files changed card on which steps write", () => {
    const steps = [
      step({ icon: "write", toolName: "workspace_create", targetPath: "a.txt", additions: 2 }),
      step({ icon: "read", toolName: "workspace_read", targetPath: "b.txt", additions: 4 })
    ];
    expect(buildFilesChangedSummary(steps)?.files.map((f) => f.path)).toEqual(["a.txt"]);
  });
});

describe("a write that changed no file", () => {
  it.each(["failed", "cancelled", "running", "pending"] as const)(
    "leaves out a %s one",
    (phase) => {
      const write = { icon: "write", toolName: "workspace_create", additions: 2 } as const;
      const steps = [
        step({ ...write, targetPath: "tides.txt", phase }),
        step({ ...write, targetPath: "harbor.txt", additions: 0 })
      ];
      expect(buildFilesChangedSummary(steps)?.files.map((file) => file.path)).toEqual([
        "harbor.txt"
      ]);
      expect(withDiffCounts(steps).map((entry) => entry.countsInDiff === true)).toEqual([
        false,
        true
      ]);
    }
  );
});

describe("buildFilesChangedSummary for a multi-file write", () => {
  it("lists one row per changed file and keeps the totals the sum of the rows", () => {
    const steps = [
      step({
        icon: "write",
        toolName: "workspace_replace",
        targetPath: "noten.py",
        additions: 4,
        deletions: 1,
        fileChanges: [
          { path: "noten.py", additions: 1, deletions: 1 },
          { path: "test_noten.py", additions: 3, deletions: 0 }
        ]
      }),
      step({
        icon: "write",
        toolName: "workspace_replace",
        targetPath: "noten.py",
        additions: 2,
        deletions: 0
      })
    ];
    const summary = buildFilesChangedSummary(steps);
    expect(summary?.files).toEqual([
      { path: "noten.py", displayName: "noten.py", additions: 3, deletions: 1 },
      { path: "test_noten.py", displayName: "test_noten.py", additions: 3, deletions: 0 }
    ]);
    expect([summary?.totalAdditions, summary?.totalDeletions]).toEqual([6, 1]);
  });
});

describe("files of the same name", () => {
  it("carry as many folders as tell them apart, the others none", () => {
    const write = { icon: "write", toolName: "workspace_replace", additions: 1 } as const;
    const paths = [
      "src/boats/mod.rs",
      "src/tides/mod.rs",
      "src/main.rs",
      "a/x/lib.rs",
      "b/x/lib.rs"
    ];
    const summary = buildFilesChangedSummary(
      paths.map((targetPath) => step({ ...write, targetPath }))
    );
    expect(summary?.files.map((file) => file.displayName)).toEqual([
      "boats/mod.rs",
      "tides/mod.rs",
      "main.rs",
      "a/x/lib.rs",
      "b/x/lib.rs"
    ]);
  });

  it("keep their whole path when one ends like the other", () => {
    const write = { icon: "write", toolName: "workspace_replace", additions: 1 } as const;
    const summary = buildFilesChangedSummary(
      ["mod.rs", "src/mod.rs"].map((targetPath) => step({ ...write, targetPath }))
    );
    expect(summary?.files.map((file) => file.displayName)).toEqual(["mod.rs", "src/mod.rs"]);
  });
});

describe("a chat's scratch", () => {
  it("is no changed file of the project", () => {
    const write = { icon: "write", toolName: "workspace_create", additions: 3 } as const;
    const steps = [
      step({ ...write, targetPath: ".mokun/tmp/c1/shim.ts" }),
      step({ ...write, targetPath: "src/tides.ts" })
    ];
    expect(buildFilesChangedSummary(steps)?.files.map((file) => file.path)).toEqual([
      "src/tides.ts"
    ]);
    expect(buildFilesChangedSummary(steps.slice(0, 1))).toBeUndefined();
  });
});
