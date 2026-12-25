import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { CheckpointManager } from "../../../checkpoints/checkpoint-manager.js";
import { ensureSandboxSocketDir, sandboxSocketDirFor } from "../../../sandbox/cache-paths.js";
import {
  attributeFailure,
  checkResultText,
  failureLinesNamingChangedFiles,
  runOnPreRunTree
} from "./done-check-baseline.js";
import { newFailureLines, normalizeFailureLine } from "../../../tools/failure-lines.js";

describe("failure attribution", () => {
  it("normalizes positions and durations but keeps error codes", () => {
    expect(normalizeFailureLine("src/a.ts(12,3): error TS2554: Expected 2 arguments", [])).toBe(
      "src/a.ts(#): error TS2554: Expected # arguments"
    );
    expect(normalizeFailureLine("Tests  3 failed | 10 passed", [])).toBeNull();
    expect(normalizeFailureLine("all good", [])).toBeNull();
  });

  it("returns only lines the run added, as original lines with positions", () => {
    const baseline = "old.ts(1,1): error TS2304: Cannot find name 'x'.";
    const post = `${baseline}\nsrc/new.ts(4,7): error TS2554: Expected 2 arguments, but got 1.`;
    expect(newFailureLines(post, baseline, [])).toEqual([
      "src/new.ts(4,7): error TS2554: Expected 2 arguments, but got 1."
    ]);
    // The same error moving to another line is not new.
    expect(
      newFailureLines("old.ts(9,1): error TS2304: Cannot find name 'x'.", baseline, [])
    ).toEqual([]);
    // A second occurrence of a known error is new.
    expect(newFailureLines(`${baseline}\n${baseline}`, baseline, [])).toHaveLength(1);
  });

  it("falls back to failures that name a changed file", () => {
    expect(failureLinesNamingChangedFiles("FAIL x\n  at f (src/a.ts:3:9)", ["src/a.ts"])).toEqual([
      "FAIL x"
    ]);
    expect(failureLinesNamingChangedFiles("FAIL legacy test", ["src/a.ts"])).toEqual([]);
  });

  it("does not claim a pre-existing failure because a passing line names a changed file", () => {
    const post = [
      "tests/test_badge.py ....",
      "tests/text_area/test_languages.py F",
      "FAILED tests/text_area/test_languages.py::test_update_highlight_query - AssertionError",
      "FAILED tests/test_badge.py::test_variant - AssertionError: assert False",
      "  src/textual/widgets/_badge.py:41: in watch_variant",
      "2 failed, 3455 passed in 276.28s"
    ].join("\n");
    expect(
      failureLinesNamingChangedFiles(post, ["tests/test_badge.py", "src/textual/widgets/_badge.py"])
    ).toEqual(["FAILED tests/test_badge.py::test_variant - AssertionError: assert False"]);
    expect(
      failureLinesNamingChangedFiles(post.split("\n").slice(0, 3).join("\n"), [
        "tests/test_badge.py"
      ])
    ).toEqual([]);
  });

  it("keeps output without any failure line the run's own when it names a changed file", () => {
    expect(failureLinesNamingChangedFiles("src/a.ts: 1 problem", ["src/a.ts"])).toEqual([
      "src/a.ts: 1 problem"
    ]);
  });

  it("reads the text of JSON check results", () => {
    expect(
      checkResultText(JSON.stringify({ success: false, findings: [{ message: "error TS1" }] }))
    ).toContain("error TS1");
    expect(checkResultText("plain")).toBe("plain");
  });
});

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

describe("pre-run tree (real git + checkpoints)", () => {
  it("rebuilds the tree before the submit without consuming the checkpoint", async () => {
    const root = await makeTempDir("mokun-baseline-");
    git(root, "init", "-q");
    await writeFile(path.join(root, "a.ts"), "export const a = 1;\n");
    await writeFile(path.join(root, "gone.ts"), "export const g = 1;\n");
    git(root, "add", "-A");
    git(root, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
    // Uncommitted user edit before the run: must survive into the baseline.
    await writeFile(path.join(root, "user.ts"), "export const u = 1;\n");

    const manager = new CheckpointManager(root);
    manager.beginRun("submit");
    manager.recordBeforeWrite("a.ts");
    await writeFile(path.join(root, "a.ts"), "export const a = 2;\n");
    manager.recordBeforeWrite("b.ts");
    await writeFile(path.join(root, "b.ts"), "export const b = 1;\n");
    manager.removeSubject("gone.ts");
    await rm(path.join(root, "gone.ts"), { force: true });

    let baselineRoot = "";
    const result = await runOnPreRunTree(root, manager, async (tree) => {
      baselineRoot = tree;
      return {
        a: await readFile(path.join(tree, "a.ts"), "utf8"),
        b: existsSync(path.join(tree, "b.ts")),
        gone: existsSync(path.join(tree, "gone.ts")),
        user: existsSync(path.join(tree, "user.ts")),
        tempOwner: ensureSandboxSocketDir(tree) === sandboxSocketDirFor(root)
      };
    });
    expect(result?.value).toEqual({
      a: "export const a = 1;\n",
      b: false,
      gone: true,
      user: true,
      tempOwner: true
    });
    await rm(sandboxSocketDirFor(root), { recursive: true, force: true });
    expect(existsSync(baselineRoot)).toBe(false); // cleaned up
    // The real workspace is untouched and the run is still undoable.
    expect(await readFile(path.join(root, "a.ts"), "utf8")).toBe("export const a = 2;\n");
    manager.rewindLast();
    expect(await readFile(path.join(root, "a.ts"), "utf8")).toBe("export const a = 1;\n");
    expect(existsSync(path.join(root, "gone.ts"))).toBe(true);
    expect(existsSync(path.join(root, "b.ts"))).toBe(false);
  }, 30_000);

  it("attributes with the baseline when one can be built, else falls back", async () => {
    const own = await attributeFailure({
      workspaceRoot: "/nonexistent",
      source: undefined,
      changedFiles: ["src/a.ts"],
      postText: "FAIL legacy",
      rerun: async () => ({ text: "", failed: false })
    });
    expect(own).toEqual({ own: [], baseline: false });
  });
});

describe("environment control (real git + checkpoints)", () => {
  const LIVE_FAILURE = "FAILED tests/test_cache.py::test_build - ImportError: cached module";
  const REGRESSION = "FAILED tests/test_total.py::test_sum - AssertionError: assert 3 == 4";

  /** A repo where this run changed `total.py` from 1 to 2 through a checkpoint. */
  async function changedRepo(): Promise<string> {
    const root = await makeTempDir("mokun-control-");
    git(root, "init", "-q");
    await writeFile(path.join(root, "total.py"), "TOTAL = 1\n");
    git(root, "add", "-A");
    git(root, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
    const manager = new CheckpointManager(root);
    manager.beginRun("submit");
    manager.recordBeforeWrite("total.py");
    await writeFile(path.join(root, "total.py"), "TOTAL = 2\n");
    sources.set(root, manager);
    return root;
  }
  const sources = new Map<string, CheckpointManager>();

  async function attribute(
    root: string,
    rerun: (tree: string, changed: boolean) => { text: string; failed: boolean } | null
  ) {
    try {
      return await attributeFailure({
        workspaceRoot: root,
        source: sources.get(root),
        changedFiles: ["total.py"],
        postText: LIVE_FAILURE,
        rerun: async (tree) =>
          rerun(tree, (await readFile(path.join(tree, "total.py"), "utf8")).includes("2"))
      });
    } finally {
      await rm(sandboxSocketDirFor(root), { recursive: true, force: true });
    }
  }

  it("does not hold a failure the changed tree does not reproduce where the baseline ran", async () => {
    const root = await changedRepo();
    const result = await attribute(root, () => ({ text: "13 passed", failed: false }));
    expect(result).toEqual({ own: [], baseline: true });
  }, 30_000);

  it("holds a failure the changed tree reproduces and the pre-run tree does not", async () => {
    const root = await changedRepo();
    const result = await attribute(root, (_tree, changed) =>
      changed ? { text: LIVE_FAILURE, failed: true } : { text: "13 passed", failed: false }
    );
    expect(result).toEqual({ own: [LIVE_FAILURE], baseline: true });
  }, 30_000);

  it("names what the control reproduces when the live tree failed differently", async () => {
    const root = await changedRepo();
    const result = await attribute(root, (tree, changed) =>
      changed
        ? { text: `${REGRESSION.replace("tests/", `${tree}/tests/`)}`, failed: true }
        : { text: "13 passed", failed: false }
    );
    expect(result).toEqual({
      own: [REGRESSION.replace("tests/", `${root}/tests/`)],
      baseline: true
    });
  }, 30_000);

  it("treats a baseline that could not run as no baseline, not as green", async () => {
    const root = await changedRepo();
    const result = await attribute(root, (_tree, changed) =>
      changed ? { text: "13 passed", failed: false } : null
    );
    // The fallback keeps only failures that name a changed file; this one names none.
    expect(result).toEqual({ own: [], baseline: false });
  }, 30_000);

  it("keeps the verdict when the control cannot run", async () => {
    const root = await changedRepo();
    const result = await attribute(root, (_tree, changed) =>
      changed ? null : { text: "13 passed", failed: false }
    );
    expect(result).toEqual({ own: [LIVE_FAILURE], baseline: true });
  }, 30_000);
});
