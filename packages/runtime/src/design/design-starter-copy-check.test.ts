import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { createHash } from "node:crypto";
import { runWithObservedToolResults } from "../tools/tool-call-context.js";
import { runStarterCopyCheck } from "./design-starter-copy-check.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const STARTER = "<!doctype html><html><body>starter</body></html>";

function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function copyResult(to: string, text: string = STARTER) {
  return {
    toolName: "read_skill_file",
    args: "{}",
    content: JSON.stringify({
      success: true,
      copied: "references/shell.html",
      to,
      sha256: digest(text)
    })
  };
}

function setup(files: Record<string, string>) {
  const root = makeTempDirSync("starter-copy-");
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }
  return root;
}

function check(
  root: string,
  results: ReturnType<typeof copyResult>[],
  writes: string[],
  runKey: object = {}
): string[] {
  const reports: string[] = [];
  runWithObservedToolResults(
    () => results,
    () =>
      runStarterCopyCheck({
        workspaceRoot: root,
        writes: writes.map((p) => ({ path: p })),
        runKey,
        report: (message) => reports.push(message)
      })
  );
  return reports;
}

describe("runStarterCopyCheck", () => {
  it("reports an untouched copy beside a different page, once per run", () => {
    const root = setup({
      "artifacts/plants/shell.html": STARTER,
      "artifacts/plants/plants.html": "<html>real</html>"
    });
    const key = {};
    const results = [copyResult("artifacts/plants/shell.html")];
    const first = check(root, results, ["artifacts/plants/plants.html"], key);
    expect(first).toHaveLength(1);
    expect(first[0]).toContain("artifacts/plants/shell.html");
    expect(check(root, results, ["artifacts/plants/plants.html"], key)).toEqual([]);
  });

  it("stays quiet when the copy was edited, is the written page, or lives elsewhere", () => {
    const edited = setup({
      "artifacts/a/shell.html": `${STARTER}<!-- edited -->`,
      "artifacts/a/a.html": "x"
    });
    expect(check(edited, [copyResult("artifacts/a/shell.html")], ["artifacts/a/a.html"])).toEqual(
      []
    );

    const written = setup({ "artifacts/a/shell.html": STARTER });
    expect(
      check(written, [copyResult("artifacts/a/shell.html")], ["artifacts/a/shell.html"])
    ).toEqual([]);

    const elsewhere = setup({ "artifacts/a/shell.html": STARTER, "artifacts/b/b.html": "x" });
    expect(
      check(elsewhere, [copyResult("artifacts/a/shell.html")], ["artifacts/b/b.html"])
    ).toEqual([]);
  });

  it("ignores deleted copies, folder copies without a digest and non-page writes", () => {
    const gone = setup({ "artifacts/a/a.html": "x" });
    expect(check(gone, [copyResult("artifacts/a/shell.html")], ["artifacts/a/a.html"])).toEqual([]);

    const noDigest = setup({ "artifacts/a/shell.html": STARTER, "artifacts/a/a.html": "x" });
    const folder = {
      toolName: "read_skill_file",
      args: "{}",
      content: JSON.stringify({ success: true, to: "artifacts/a/shell.html", writtenPaths: ["a"] })
    };
    expect(check(noDigest, [folder], ["artifacts/a/a.html"])).toEqual([]);

    const css = setup({ "artifacts/a/shell.html": STARTER, "artifacts/a/a.css": "x" });
    expect(check(css, [copyResult("artifacts/a/shell.html")], ["artifacts/a/a.css"])).toEqual([]);
  });
});
