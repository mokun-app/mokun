import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { workspaceQualityScan } from "./workspace-quality-scan.js";
import {
  countLines,
  GOD_FILE_ERROR_LINES,
  GOD_FILE_SMELL_LINES,
  godFileErrorArmed
} from "./workspace-quality-god-file.js";

describe("quality size semantics", () => {
  it("pins the canonical thresholds and trailing-newline line count", () => {
    expect(GOD_FILE_SMELL_LINES).toBe(400);
    expect(GOD_FILE_ERROR_LINES).toBe(650);
    expect(countLines("")).toBe(0);
    expect(countLines("one")).toBe(1);
    expect(countLines("one\n")).toBe(2);
    expect(countLines("one\r\ntwo")).toBe(2);
  });
});

describe("godFileErrorArmed", () => {
  it("fails open without session evidence", () => {
    expect(godFileErrorArmed({ rel: "src/a.ts", lineCount: 863 })).toBe(false);
  });

  it("brownfield fail-open: created or grown files stay suggestions, only a quality-pass ask arms the error", () => {
    // A session-created 700-line file is a suggestion with the budget spelled
    // out — the model sheds lines to the limit, but Done is not walled (the
    // quality gate must not fight a plan-shaped build, session 75954b4f).
    expect(
      godFileErrorArmed({
        rel: "src/new.ts",
        lineCount: 660,
        delta: { createdPaths: ["src/new.ts"] }
      })
    ).toBe(false);
    expect(
      godFileErrorArmed({
        rel: "src/app.ts",
        lineCount: 700,
        delta: { baselineLineCountByPath: { "src/app.ts": 640 } }
      })
    ).toBe(false);
    // An explicit quality-pass ask is the one case that re-arms the error.
    expect(
      godFileErrorArmed({
        rel: "src/legacy.ts",
        lineCount: 863,
        delta: { qualityPassRequested: true }
      })
    ).toBe(true);
  });

  it("does not arm for pre-existing 650+ files the session merely touched", () => {
    expect(
      godFileErrorArmed({
        rel: "js/deep-clone.js",
        lineCount: 900,
        delta: {
          modifiedPaths: ["js/deep-clone.js"],
          baselineLineCountByPath: { "js/deep-clone.js": 863 }
        }
      })
    ).toBe(false);
  });
});

describe("workspaceQualityScan", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await makeTempDir("mokun-quality-scan-");
  });

  it("flags eval and hardcoded secrets", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "src", "unsafe.ts"),
      `
export function run(input: string) {
  eval(input);
  const api_key = "sk-live-super-secret-key-12345";
  return api_key;
}
`.trim(),
      "utf8"
    );

    const raw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/unsafe.ts"]
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ rule: string; severity: string }>;
    };

    expect(result.success).toBe(false);
    expect(result.findings.some((f) => f.rule === "no-eval")).toBe(true);
    expect(result.findings.some((f) => f.rule === "hardcoded-secret")).toBe(true);
  });

  it("flags god files and duplicate logic blocks", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const sharedBlock = `
export function processUserRecord(record: Record<string, unknown>) {
  const id = String(record.id ?? "");
  if (!id) throw new Error("missing id");
  const normalized = id.trim().toLowerCase();
  return { id: normalized, payload: record };
}
`.trim();

    const filler = Array.from({ length: 420 }, (_, i) => `const line${i} = ${i};`).join("\n");
    await writeFile(path.join(tmpDir, "src", "a.ts"), `${sharedBlock}\n${filler}`, "utf8");
    await writeFile(
      path.join(tmpDir, "src", "b.ts"),
      `${sharedBlock}\nexport const x = 1;`,
      "utf8"
    );

    const raw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/a.ts", "src/b.ts"]
    });
    const result = JSON.parse(raw) as {
      findings: Array<{ rule: string }>;
    };

    expect(result.findings.some((f) => f.rule === "god-file")).toBe(true);
    expect(result.findings.some((f) => f.rule === "duplicate-logic-block")).toBe(true);
  });

  it("error-severity god-files only under qualityPassRequested; suggestions always name the budget", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const warningSized = Array.from({ length: 410 }, (_, i) => `const w${i} = ${i};`).join("\n");
    const errorSized = Array.from({ length: 660 }, (_, i) => `const e${i} = ${i};`).join("\n");
    await writeFile(path.join(tmpDir, "src", "aaa.ts"), warningSized, "utf8");
    await writeFile(path.join(tmpDir, "src", "zzz.ts"), errorSized, "utf8");

    // Session-created 660-line file: suggestion (success stays true), with the
    // exact line budget visible so the model never has to guess the threshold.
    const advisoryRaw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/aaa.ts", "src/zzz.ts"],
      sessionDelta: { createdPaths: ["src/zzz.ts"], qualityPassRequested: false }
    });
    const advisory = JSON.parse(advisoryRaw) as {
      success: boolean;
      error_count: number;
      findings: Array<{
        severity: string;
        file: string;
        rule: string;
        message: string;
        hint?: string;
      }>;
    };
    expect(advisory.success).toBe(true);
    expect(advisory.error_count).toBe(0);
    const advisoryGod = advisory.findings.find(
      (f) => f.rule === "god-file" && f.file.includes("zzz.ts")
    );
    expect(advisoryGod?.severity).toBe("warning");
    expect(advisoryGod?.message).toContain("650-line error budget");
    expect(advisoryGod?.message).toContain("10 over");
    expect(advisoryGod?.message).toContain("advisory");
    expect(advisoryGod?.hint).toContain("shed 10 lines to reach 650");

    // With qualityPassRequested the same file is a real error (Done-deny).
    const errorRaw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/zzz.ts"],
      sessionDelta: { qualityPassRequested: true }
    });
    const errorResult = JSON.parse(errorRaw) as {
      success: boolean;
      findings: Array<{ rule: string; severity: string; message: string }>;
    };
    expect(errorResult.success).toBe(false);
    const errFinding = errorResult.findings.find((f) => f.rule === "god-file");
    expect(errFinding?.severity).toBe("error");
    expect(errFinding?.message).toContain("active");
    expect(errFinding?.message).toContain("error budget");
  });

  it("names the budget without a shed count when the file is exactly at the smell band", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const smellSized = Array.from({ length: 405 }, (_, i) => `const s${i} = ${i};`).join("\n");
    await writeFile(path.join(tmpDir, "src", "b.ts"), smellSized, "utf8");

    const raw = await workspaceQualityScan({ workspaceRoot: tmpDir, paths: ["src/b.ts"] });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ rule: string; severity: string; message: string }>;
    };
    const god = result.findings.find((f) => f.rule === "god-file");
    expect(god?.severity).toBe("warning");
    expect(god?.message).toContain("advisory");
    expect(god?.message).not.toContain("over the");
    expect(result.success).toBe(true);
  });

  it("treats large Python modules as warning, not verify-blocking error", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const bigPy = Array.from({ length: 700 }, (_, i) => `x${i} = ${i}`).join("\n");
    await writeFile(path.join(tmpDir, "src", "big.py"), bigPy, "utf8");

    const raw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/big.py"]
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ severity: string; rule: string; file: string }>;
    };
    const god = result.findings.find((f) => f.rule === "god-file");
    expect(god?.severity).toBe("warning");
    expect(result.success).toBe(true);
  });

  it("ignores deleted paths instead of unread errors", async () => {
    const raw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/deleted.ts"]
    });
    const result = JSON.parse(raw) as {
      findings: Array<{ rule: string }>;
    };
    expect(result.findings.some((f) => f.rule === "unreadable-file")).toBe(false);
  });

  it("hints at stale dependencies in package.json", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "package.json"),
      JSON.stringify({ dependencies: { react: "^16.14.0" } }, null, 2),
      "utf8"
    );
    await writeFile(path.join(tmpDir, "src", "app.tsx"), "export const App = () => null;", "utf8");

    const raw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/app.tsx"]
    });
    const result = JSON.parse(raw) as {
      findings: Array<{ rule: string; file: string }>;
    };

    expect(
      result.findings.some((f) => f.rule === "stale-dependency-hint" && f.file === "package.json")
    ).toBe(true);
  });

  it("does not fail the error channel on a pre-existing 863-line file when only CSS was written", async () => {
    await mkdir(path.join(tmpDir, "js"), { recursive: true });
    await mkdir(path.join(tmpDir, "css"), { recursive: true });
    const deepClone = Array.from({ length: 863 }, (_, i) => `export const c${i} = ${i};`).join(
      "\n"
    );
    await writeFile(path.join(tmpDir, "js", "deep-clone.js"), deepClone, "utf8");
    await writeFile(path.join(tmpDir, "css", "base.css"), "body { color: white; }\n", "utf8");

    const raw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["js/deep-clone.js"],
      sessionDelta: { modifiedPaths: ["css/base.css"] }
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ rule: string; severity: string; file: string }>;
    };
    const god = result.findings.find((f) => f.rule === "god-file");
    expect(god?.severity).toBe("warning");
    expect(result.success).toBe(true);
  });

  it("keeps a session-grown 640→700 file a suggestion with the budget named (no Done wall)", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const grown = Array.from({ length: 700 }, (_, i) => `const n${i} = ${i};`).join("\n");
    await writeFile(path.join(tmpDir, "src", "app.ts"), grown, "utf8");

    const raw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/app.ts"],
      sessionDelta: {
        modifiedPaths: ["src/app.ts"],
        baselineLineCountByPath: { "src/app.ts": 640 }
      }
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ rule: string; severity: string; message: string }>;
    };
    // Suggestion, not error: growth across the threshold arms nothing without an
    // explicit quality-pass ask (brownfield fail-open contract above).
    expect(result.success).toBe(true);
    const god = result.findings.find((f) => f.rule === "god-file");
    expect(god?.severity).toBe("warning");
    expect(god?.message).toContain("50 over the 650-line error budget");
  });

  it("keeps a new 650+ session-created file a suggestion (no Done wall)", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const created = Array.from({ length: 660 }, (_, i) => `const n${i} = ${i};`).join("\n");
    await writeFile(path.join(tmpDir, "src", "new-god.ts"), created, "utf8");

    const raw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/new-god.ts"],
      sessionDelta: { createdPaths: ["src/new-god.ts"] }
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ rule: string; severity: string; message: string }>;
    };
    expect(result.success).toBe(true);
    const god = result.findings.find((f) => f.rule === "god-file");
    expect(god?.severity).toBe("warning");
    expect(god?.message).toContain("advisory");
  });

  it("errors on pre-existing 650+ files when the user asked for a quality pass", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const existing = Array.from({ length: 660 }, (_, i) => `const n${i} = ${i};`).join("\n");
    await writeFile(path.join(tmpDir, "src", "legacy.ts"), existing, "utf8");

    const raw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/legacy.ts"],
      sessionDelta: { qualityPassRequested: true }
    });
    const result = JSON.parse(raw) as { success: boolean };
    expect(result.success).toBe(false);
  });

  it("treats a 650+ JS file as warning when session delta is omitted", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const existing = Array.from({ length: 660 }, (_, i) => `const n${i} = ${i};`).join("\n");
    await writeFile(path.join(tmpDir, "src", "untouched.ts"), existing, "utf8");

    const raw = await workspaceQualityScan({
      workspaceRoot: tmpDir,
      paths: ["src/untouched.ts"]
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ rule: string; severity: string }>;
    };
    expect(result.findings.find((f) => f.rule === "god-file")?.severity).toBe("warning");
    expect(result.success).toBe(true);
  });
});
