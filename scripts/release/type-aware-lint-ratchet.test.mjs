import { describe, expect, it } from "vitest";

import {
  evaluateRegressions,
  parseLintOutput,
  findingFingerprints,
  fingerprintRegressions,
  sourceIdentity,
  staleBaselineRows
} from "./type-aware-lint-ratchet.mjs";

describe("type-aware lint ratchet runner", () => {
  it("accepts a non-zero ESLint exit when ordinary rule findings are present", () => {
    expect(
      parseLintOutput({
        status: 1,
        stdout: JSON.stringify([{ filePath: "file.ts", messages: [{ ruleId: "rule/name" }] }]),
        stderr: ""
      })
    ).toHaveLength(1);
  });

  it("fails on parser/configuration output without a rule id", () => {
    expect(() =>
      parseLintOutput({
        status: 1,
        stdout: JSON.stringify([
          { filePath: "file.ts", messages: [{ ruleId: null, fatal: true }] }
        ]),
        stderr: "Parsing error"
      })
    ).toThrow(/failed before|Parsing error/);
  });

  it("fails when the process cannot emit JSON", () => {
    expect(() => parseLintOutput({ status: 1, stdout: "", stderr: "command not found" })).toThrow(
      /did not emit JSON/
    );
  });

  it.each([0, 1, 2])("rejects partial reports with parser errors even at exit %i", (status) => {
    expect(() =>
      parseLintOutput({
        status,
        stdout: JSON.stringify([
          { filePath: "valid.ts", messages: [{ ruleId: "rule/name" }] },
          {
            filePath: "broken.ts",
            messages: [{ ruleId: null, fatal: true, message: "Parsing error" }]
          }
        ])
      })
    ).toThrow(/failed before/);
  });

  it.each([
    { status: 2 },
    { status: null, signal: "SIGTERM" },
    { status: 1, error: new Error("spawn failed") }
  ])("rejects failed invocations even with ordinary findings: %j", (result) => {
    expect(() =>
      parseLintOutput({
        ...result,
        stdout: JSON.stringify([{ filePath: "file.ts", messages: [{ ruleId: "rule/name" }] }])
      })
    ).toThrow(/failed before/);
  });

  it("rejects missing message arrays rather than counting them as zero findings", () => {
    expect(() => parseLintOutput({ status: 0, stdout: '[{"filePath":"file.ts"}]' })).toThrow(
      /invalid file report/
    );
  });

  it("accepts a successful clean scan", () => {
    expect(
      parseLintOutput({ status: 0, stdout: '[{"filePath":"file.ts","messages":[]}]' })
    ).toHaveLength(1);
  });

  it("preserves ordinary non-rule warnings without mistaking them for parser failure", () => {
    expect(
      parseLintOutput({
        status: 0,
        stdout: JSON.stringify([
          {
            filePath: "file.ts",
            messages: [{ ruleId: null, severity: 1, message: "Unused eslint-disable directive." }]
          }
        ])
      })
    ).toHaveLength(1);
  });

  it("rejects an inconsistent fatal count even if another file has ordinary findings", () => {
    expect(() =>
      parseLintOutput({
        status: 1,
        stdout: JSON.stringify([
          { filePath: "file.ts", messages: [{ ruleId: "rule/name" }] },
          { filePath: "broken.ts", fatalErrorCount: 1, messages: [] }
        ])
      })
    ).toThrow(/failed before/);
  });
});

// --- CQR-06: category guard — a falling total must not mask category growth ---

describe("type-aware lint ratchet category guard (CQR-06)", () => {
  const RULE_A = "@typescript-eslint/no-floating-promises";
  const UNSAFE = "@typescript-eslint/no-unsafe-member-access";

  it("fails when a guarded category grows even if the total falls", () => {
    const regressions = evaluateRegressions(
      { [RULE_A]: 2, [UNSAFE]: 400 }, // total fell 999→402, but unsafe grew
      { [RULE_A]: 4, [UNSAFE]: 327 },
      [RULE_A, UNSAFE]
    );
    expect(regressions).toEqual([`${UNSAFE}: 400 > baseline 327`]);
  });

  it("passes when guarded categories stay at or below baseline", () => {
    const regressions = evaluateRegressions(
      { [RULE_A]: 3, [UNSAFE]: 200 },
      { [RULE_A]: 4, [UNSAFE]: 327 },
      [RULE_A, UNSAFE]
    );
    expect(regressions).toEqual([]);
  });

  it("treats a rule absent from baseline as baseline 0 (new category fails)", () => {
    const regressions = evaluateRegressions({ "@typescript-eslint/no-unsafe-call": 5 }, {}, [
      "@typescript-eslint/no-unsafe-call"
    ]);
    expect(regressions).toEqual(["@typescript-eslint/no-unsafe-call: 5 > baseline 0"]);
  });
});

describe("finding identity ratchet", () => {
  const rule = "unsafe";
  const report = (source, line = 1, filePath = "/repo/a.ts") => [
    { filePath, source, messages: [{ ruleId: rule, line, column: 1 }] }
  ];
  const fingerprints = (source, line, file) =>
    findingFingerprints(report(source, line, file), "/repo", [rule]);
  it("rejects replacement in an unchanged category and accepts line drift", () => {
    const baseline = fingerprints("bad.first();");
    expect(fingerprintRegressions(fingerprints("bad.second();"), baseline)).toHaveLength(1);
    expect(fingerprintRegressions(fingerprints("// comment\n\nbad.first();", 3), baseline)).toEqual(
      []
    );
  });
  it("keeps identical findings as a multiset", () => {
    const reports = report("bad.first();\nbad.first();");
    reports[0].messages.push({ ruleId: rule, line: 2, column: 1 });
    expect(
      fingerprintRegressions(
        findingFingerprints(reports, "/repo", [rule]),
        fingerprints("bad.first();")
      )
    ).toHaveLength(1);
  });
  it("requires an explicit rename mapping; relocation alone cannot erase debt", () => {
    const baseline = fingerprints("bad.first();");
    const moved = fingerprints("bad.first();", 1, "/repo/b.ts");
    expect(fingerprintRegressions(moved, baseline)).toHaveLength(1);
    expect(fingerprintRegressions(moved, baseline, { "a.ts": "b.ts" })).toEqual([]);
  });
  it("rejects moving the same call into a different lexical owner", () => {
    const original = fingerprints("function oldOwner() {\nbad.first();\n}", 2);
    const moved = fingerprints("function newOwner() {\nbad.first();\n}", 2);
    expect(fingerprintRegressions(moved, original)).toHaveLength(1);
  });

  it("does not normalize distinct string literals together", () => {
    expect(sourceIdentity('bad("a b");')).not.toBe(sourceIdentity('bad("a  b");'));
  });
  it("fails closed without a migrated identity baseline", () => {
    expect(fingerprintRegressions({}, undefined)).toHaveLength(1);
  });
});

describe("shrink-only rules", () => {
  const row = (rule, id = "h") => JSON.stringify(["packages/runtime/src/a.ts", rule, id]);
  const base = row("@typescript-eslint/require-await");
  const other = row("@typescript-eslint/no-unsafe-call");

  it("reports a baseline row the tree no longer produces, or produces less often", () => {
    expect(staleBaselineRows({}, { [base]: 2 })).toHaveLength(1);
    expect(staleBaselineRows({ [base]: 1 }, { [base]: 2 })).toHaveLength(1);
  });

  it("accepts an unchanged row, ignores rules outside the shrink-only set and a missing baseline", () => {
    expect(staleBaselineRows({ [base]: 2 }, { [base]: 2 })).toEqual([]);
    expect(staleBaselineRows({}, { [other]: 2 })).toEqual([]);
    expect(staleBaselineRows({}, null)).toEqual([]);
  });

  it("treats growth of a shrink-only rule as a new finding", () => {
    expect(fingerprintRegressions({ [base]: 3 }, { [base]: 2 })).toHaveLength(1);
  });
});
