import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { workspacePerfScan } from "./workspace-perf-scan.js";

describe("workspacePerfScan", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await makeTempDir("mokun-perf-scan-");
  });

  it("flags ctx.filter in animation files", async () => {
    await mkdir(path.join(tmpDir, "src", "render"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "src", "render", "canvas.ts"),
      `
export function draw(ctx: CanvasRenderingContext2D) {
  requestAnimationFrame(loop);
  ctx.filter = 'blur(12px)';
  for (let i = 0; i < count; i++) ctx.arc(i, i, 2, 0, 6);
}
`.trim(),
      "utf8"
    );

    const raw = await workspacePerfScan({
      workspaceRoot: tmpDir,
      paths: ["src/render/canvas.ts"]
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      interactive_files: number;
      findings: Array<{ rule: string; severity: string }>;
    };

    expect(result.interactive_files).toBe(1);
    expect(result.success).toBe(false);
    expect(result.findings.some((f) => f.rule === "no-ctx-filter-in-animation")).toBe(true);
  });

  it("skips non-interactive files", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "src", "math.ts"),
      "export function add(a: number, b: number) { return a + b; }",
      "utf8"
    );

    const raw = await workspacePerfScan({
      workspaceRoot: tmpDir,
      paths: ["src/math.ts"]
    });
    const result = JSON.parse(raw) as { interactive_files: number; summary: string };
    expect(result.interactive_files).toBe(0);
    expect(result.summary).toContain("No interactive");
  });

  it("flags orphan modules in interactive projects", async () => {
    await mkdir(path.join(tmpDir, "src", "sim"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "src", "main.ts"),
      "import { tick } from './app.js';\ntick();",
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "src", "app.ts"),
      `
export function tick() {
  requestAnimationFrame(tick);
}
`.trim(),
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "src", "sim", "particles.ts"),
      "export function tickParticles() { return 1; }",
      "utf8"
    );

    const raw = await workspacePerfScan({
      workspaceRoot: tmpDir,
      paths: ["src/main.ts", "src/app.ts", "src/sim/particles.ts"]
    });
    const result = JSON.parse(raw) as {
      findings: Array<{ rule: string; file: string }>;
    };
    expect(
      result.findings.some(
        (f) => f.rule === "orphan-source-module" && f.file === "src/sim/particles.ts"
      )
    ).toBe(true);
  });

  it("treats NodeNext .js spellings, dynamic import() and require() as reachable", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const files: Record<string, string> = {
      "src/main.ts":
        "import { tick } from './app.js';\nconst lazy = () => import('./lazy');\nconst legacy = require('./legacy');\ntick(lazy, legacy);",
      "src/app.ts": "export function tick() { requestAnimationFrame(tick); }",
      "src/lazy.ts": "export const lazy = 1;",
      "src/legacy.ts": "export const legacy = 2;",
      "src/unused.ts": "export const unused = 3;"
    };
    for (const [rel, body] of Object.entries(files)) {
      await writeFile(path.join(tmpDir, rel), body, "utf8");
    }

    const raw = await workspacePerfScan({ workspaceRoot: tmpDir, paths: Object.keys(files) });
    const orphans = (
      JSON.parse(raw) as { findings: Array<{ rule: string; file: string }> }
    ).findings
      .filter((f) => f.rule === "orphan-source-module")
      .map((f) => f.file);

    expect(orphans).toEqual(["src/unused.ts"]);
  });
});
