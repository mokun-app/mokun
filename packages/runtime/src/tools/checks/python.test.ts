import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

const runCommand = vi.hoisted(() => vi.fn());
vi.mock("./check-common.js", async (original) => ({
  ...(await original<typeof import("./check-common.js")>()),
  runCommand
}));

const { runPythonLint } = await import("./python.js");

describe("runPythonLint without ruff on the machine", () => {
  let root: string;
  beforeEach(() => {
    root = makeTempDirSync("python-lint-");
    runCommand.mockResolvedValue({ result: null, timedOut: false });
  });

  it("has nothing to report for a project that never set ruff up", async () => {
    writeFileSync(path.join(root, "pyproject.toml"), '[project]\nname = "demo"\n');
    expect(await runPythonLint(root, ["a.py"])).toMatchObject({
      skipped: true,
      notApplicable: true
    });
  });

  it.each([
    ["ruff.toml", "line-length = 100\n"],
    ["pyproject.toml", "[tool.ruff.lint]\nselect = []\n"]
  ])("stays unchecked when %s sets ruff up", async (name, text) => {
    writeFileSync(path.join(root, name), text);
    const result = await runPythonLint(root, ["a.py"]);
    expect(result.skipped).toBe(true);
    expect(result.notApplicable).toBeUndefined();
  });

  it("stays unchecked when ruff was cut by its deadline", async () => {
    runCommand.mockResolvedValue({ result: null, timedOut: true });
    expect((await runPythonLint(root, ["a.py"])).notApplicable).toBeUndefined();
  });
});
