/**
 * Data the host stages and later trusts or applies is staged under Mokun's config
 * dir (`makeHostStagingDir*`), not in the OS temp dir: a sandboxed background task
 * can write there and swap a file between validation and use. A `mkdtemp` whose
 * prefix is rooted at `os.tmpdir()` is reserved for the reviewed sites below, none
 * of which applies what it stages.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { findWorkspaceFiles } from "./workspace/workspace-scan-utils.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SRC = "packages/runtime/src/";

const SCRATCH_RENDER = "scratch for a converter; output is read back as data, never applied";

/** Reviewed OS-temp staging, file -> why nothing staged there is trusted afterwards. */
const TMPDIR_ALLOW: Record<string, string> = {
  "design/design-system-office-render.ts": SCRATCH_RENDER,
  "tools/document/office-render.ts": SCRATCH_RENDER,
  "tools/document/page-render.ts": SCRATCH_RENDER,
  "tools/document/platform-ocr.ts": SCRATCH_RENDER,
  "tools/document/quicklook-render.ts": SCRATCH_RENDER,
  "speech/transcribe-whisper.ts": SCRATCH_RENDER,
  "tools/document/extract-artifact.ts": SCRATCH_RENDER,
  "tools/document/formats/email.ts": SCRATCH_RENDER,
  "tools/document/formats/legacy.ts": SCRATCH_RENDER,
  "ipc/document-preview.ts": SCRATCH_RENDER,
  "tools/office-edit/pdf-lib-engine.ts": SCRATCH_RENDER,
  "tools/artifact/artifact-video.ts":
    "render scratch; the finished file is copied out and not re-read as input",
  "tools/artifact/artifact-export-pptx.ts":
    "render scratch; the finished file is copied out and not re-read as input",
  "tools/run-analysis/run-analysis.ts":
    "plot directory the sandboxed script is meant to write; read back as data",
  "tools/run-analysis/run-analysis-kernel.ts":
    "output directory the sandboxed kernel is meant to write; read back as data",
  "sandbox/registry-proxy.ts": "unix socket the sandboxed shell must reach",
  "skills/skill-exporter.ts": "default output location handed to the user, not input to anything",
  "replay/replay-runner.ts": "replay workspace; the run itself is the sandboxed subject"
};

const MKDTEMP = new Set(["mkdtemp", "mkdtempSync"]);

function isTmpdirCall(node: ts.Node): boolean {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  return (
    (ts.isIdentifier(callee) && callee.text === "tmpdir") ||
    (ts.isPropertyAccessExpression(callee) && callee.name.text === "tmpdir")
  );
}

function containsTmpdir(node: ts.Node): boolean {
  let found = isTmpdirCall(node);
  ts.forEachChild(node, (child) => {
    if (!found) found = containsTmpdir(child);
  });
  return found;
}

/** Lines of `mkdtemp(...)` calls whose prefix is built from the OS temp dir. */
function tmpdirMkdtemps(file: string, source: string): number[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : "";
      if (MKDTEMP.has(name) && node.arguments[0] && containsTmpdir(node.arguments[0])) {
        lines.push(tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return lines;
}

describe("host staging", () => {
  it("no module stages under the OS temp dir outside the reviewed list", async () => {
    const hits: string[] = [];
    const seen = new Set<string>();
    for (const directory of ["packages/runtime/src", "packages/host/src"]) {
      const files = await findWorkspaceFiles({
        workspaceRoot: path.join(ROOT, directory),
        limit: Number.MAX_SAFE_INTEGER,
        filePattern: /\.ts$/
      });
      for (const relative of files) {
        if (relative.endsWith(".test.ts") || relative.endsWith(".d.ts")) continue;
        const file = path.posix.join(directory, relative);
        const lines = tmpdirMkdtemps(file, readFileSync(path.join(ROOT, file), "utf8"));
        if (lines.length === 0) continue;
        const key = file.startsWith(SRC) ? file.slice(SRC.length) : file;
        seen.add(key);
        if (!(key in TMPDIR_ALLOW)) hits.push(...lines.map((line) => `${file}:${line}`));
      }
    }
    expect(hits).toEqual([]);
    expect(Object.keys(TMPDIR_ALLOW).filter((key) => !seen.has(key))).toEqual([]);
  });

  it("detects an os.tmpdir() rooted prefix, aliased or not", () => {
    const source = [
      `mkdtempSync(path.join(os.tmpdir(), "a-"));`,
      `await mkdtemp(join(tmpdir(), "b-"));`,
      `mkdtempSync(path.join(root, "c-"));`
    ].join("\n");
    expect(tmpdirMkdtemps("f.ts", source)).toEqual([1, 2]);
  });
});
