import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { planHarnessAutoChecks } from "./harness-check-plan.js";
import {
  deriveChangeMagnitude,
  filterHarnessChecksForEvidenceTier,
  readCurrentLineFingerprints,
  resolveEvidenceRequirementTier,
  shouldRunFinalAutoVerifyForTier,
  TRIVIAL_DONE_MAX_LINES
} from "./change-magnitude.js";
import { fingerprintLines } from "./line-fingerprint.js";
import { createQaGateState } from "./qa-gate.js";
import type { VerificationSniff } from "./verification-router.js";
import { makeTempDir } from "@mokun/core/test-support";

const plainCodeSniff: VerificationSniff = {
  changedCodeFiles: ["src/a.ts"],
  changedWebFiles: [],
  servedSources: [],
  needsVanillaWebChecks: false,
  needsPresentationWebChecks: false,
  needsInteractivePerfScan: false
};

/** `count` distinct numbered lines; `tag` makes a same-length but different text. */
function sourceLines(count: number, tag = "a"): string {
  return Array.from({ length: count }, (_, i) => `const ${tag}${i} = compute(${i});`).join("\n");
}

describe("resolveEvidenceRequirementTier (WS-D)", () => {
  it("classifies a single small low-risk edit as trivial", () => {
    const tier = resolveEvidenceRequirementTier(
      deriveChangeMagnitude({
        changedFiles: ["src/util.ts"],
        baselineLinesByPath: { "src/util.ts": fingerprintLines(sourceLines(10)) },
        currentLinesByPath: { "src/util.ts": fingerprintLines(sourceLines(13)) }
      })
    );
    expect(tier).toBe("trivial");
    expect(3).toBeLessThanOrEqual(TRIVIAL_DONE_MAX_LINES);
  });

  it("requires major verification for greenfield-scale edits", () => {
    const files = Array.from({ length: 15 }, (_, i) => `src/f${i}.ts`);
    expect(
      resolveEvidenceRequirementTier(
        deriveChangeMagnitude({
          changedFiles: files,
          baselineLinesByPath: Object.fromEntries(files.map((f) => [f, fingerprintLines("")])),
          currentLinesByPath: Object.fromEntries(
            files.map((f) => [f, fingerprintLines(sourceLines(40))])
          )
        })
      )
    ).toBe("major");
  });

  it("requires major for package manifest edits", () => {
    expect(
      resolveEvidenceRequirementTier(
        deriveChangeMagnitude({
          changedFiles: ["package.json"],
          baselineLinesByPath: { "package.json": fingerprintLines(sourceLines(20)) },
          currentLinesByPath: { "package.json": fingerprintLines(sourceLines(23)) }
        })
      )
    ).toBe("major");
  });

  it("does not rate a small edit by its folder or file name", () => {
    for (const file of [
      "src/middleware/logger.ts",
      "src/auth/token.ts",
      "Dockerfile",
      ".github/ci.yml"
    ]) {
      expect(
        resolveEvidenceRequirementTier(
          deriveChangeMagnitude({
            changedFiles: [file],
            baselineLinesByPath: { [file]: fingerprintLines(sourceLines(10)) },
            currentLinesByPath: { [file]: fingerprintLines(sourceLines(11)) }
          })
        )
      ).toBe("trivial");
    }
  });

  it("requires major when any ecosystem's dependency manifest changes", () => {
    for (const file of ["Cargo.toml", "svc/go.mod", "Gemfile", "composer.json", "pyproject.toml"]) {
      const magnitude = deriveChangeMagnitude({
        changedFiles: [file],
        baselineLinesByPath: { [file]: fingerprintLines(sourceLines(10)) },
        currentLinesByPath: { [file]: fingerprintLines(sourceLines(11)) }
      });
      expect(magnitude.packageManifestChanged).toBe(true);
      expect(resolveEvidenceRequirementTier(magnitude)).toBe("major");
    }
  });

  it("skips final auto-verify for trivial tier", () => {
    expect(shouldRunFinalAutoVerifyForTier("trivial")).toBe(false);
    expect(shouldRunFinalAutoVerifyForTier("standard")).toBe(true);
  });

  it("filters project verify out of standard-tier final checks", () => {
    const demanded = planHarnessAutoChecks({
      milestone: "final",
      sniff: { ...plainCodeSniff, changedCodeFiles: ["src/a.ts", "src/b.ts"] },
      state: createQaGateState(),
      registryToolNames: [],
      changedFiles: ["src/a.ts", "src/b.ts"],
      workspaceRoot: process.cwd()
    });
    const filtered = filterHarnessChecksForEvidenceTier(demanded, "standard");
    expect(demanded).toContain("workspace_verify_project");
    expect(filtered).not.toContain("workspace_verify_project");
  });
});

describe("evidence tier from disk lines", () => {
  const magnitudeOf = (before: string, after: string, file = "src/fix.ts") =>
    deriveChangeMagnitude({
      changedFiles: [file],
      baselineLinesByPath: { [file]: fingerprintLines(before) },
      currentLinesByPath: { [file]: fingerprintLines(after) }
    });
  const tierOf = (before: string, after: string) =>
    resolveEvidenceRequirementTier(magnitudeOf(before, after));

  it("reads the current lines of a file for async tier resolution", async () => {
    const root = await makeTempDir("mokun-done-lines-");
    await writeFile(path.join(root, "fix.ts"), "a\nb\nc\n", "utf8");
    try {
      const current = await readCurrentLineFingerprints(root, ["fix.ts"]);
      const magnitude = deriveChangeMagnitude({
        changedFiles: ["fix.ts"],
        baselineLinesByPath: { "fix.ts": fingerprintLines("") },
        currentLinesByPath: current
      });
      expect(magnitude.linesDelta).toBe(3);
      expect(resolveEvidenceRequirementTier(magnitude)).toBe("trivial");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("counts a missing file as all baseline lines removed", async () => {
    const root = await makeTempDir("mokun-done-lines-");
    try {
      const current = await readCurrentLineFingerprints(root, ["gone.ts"]);
      const magnitude = deriveChangeMagnitude({
        changedFiles: ["gone.ts"],
        baselineLinesByPath: { "gone.ts": fingerprintLines(sourceLines(30)) },
        currentLinesByPath: current
      });
      expect(magnitude.linesDelta).toBe(30);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("does not rate a same-length rewrite of a 300-line file as trivial", () => {
    const magnitude = magnitudeOf(sourceLines(300, "a"), sourceLines(300, "b"));
    expect(magnitude.linesDelta).toBe(300);
    expect(resolveEvidenceRequirementTier(magnitude)).toBe("standard");
  });

  it("keeps a 3-line edit inside a 300-line file trivial", () => {
    const before = sourceLines(300).split("\n");
    const after = [...before];
    after[10] = "const patched = 1;";
    after[150] = "const patched = 2;";
    after[290] = "const patched = 3;";
    const magnitude = magnitudeOf(before.join("\n"), after.join("\n"));
    expect(magnitude.linesDelta).toBe(3);
    expect(resolveEvidenceRequirementTier(magnitude)).toBe("trivial");
  });

  it("counts a new 10-line file as 10 changed lines", () => {
    expect(magnitudeOf("", sourceLines(10)).linesDelta).toBe(10);
  });

  it("counts a 30-line deletion as 30 changed lines", () => {
    expect(magnitudeOf(sourceLines(100), sourceLines(70)).linesDelta).toBe(30);
  });

  it("is not fooled by moving a line or by a trailing newline", () => {
    const text = sourceLines(40);
    const lines = text.split("\n");
    const reordered = [lines[1], lines[0], ...lines.slice(2)].join("\n");
    expect(magnitudeOf(text, reordered).linesDelta).toBe(0);
    expect(magnitudeOf(text, `${text}\n`).linesDelta).toBe(0);
    expect(tierOf(text, `${text}\nconst extra = 1;`)).toBe("trivial");
  });

  it("stays unknown, never trivial, without live lines", () => {
    const magnitude = deriveChangeMagnitude({
      changedFiles: ["src/fix.ts"],
      baselineLinesByPath: { "src/fix.ts": fingerprintLines(sourceLines(5)) }
    });
    expect(magnitude.linesDelta).toBe(Number.POSITIVE_INFINITY);
    expect(resolveEvidenceRequirementTier(magnitude)).toBe("standard");
  });
});
