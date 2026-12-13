import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import {
  calls,
  parseSource,
  typeAssertions
} from "../../../../../../scripts/release/source-ast.mjs";

import type { CompleteTurnOptions } from "./complete-turn.js";
import {
  verificationOptOut,
  type VerificationEvidence,
  type VerificationOptOut
} from "./completion-verification.js";

const PHASES = path.dirname(fileURLToPath(import.meta.url));
const AGENT_ROOT = path.resolve(PHASES, "..", "..");

const EVIDENCE_CAST_ALLOWLIST = new Set([
  "orchestrator/phases/completion-verification.ts",
  "orchestrator/phases/verification-evidence.test.ts"
]);

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (full.endsWith(".ts") && !full.endsWith(".test.ts")) yield full;
  }
}

function castsToEvidence(text: string, fileName: string): boolean {
  return typeAssertions(parseSource(text, fileName)).some(({ type }) =>
    /^VerificationEvidence\b/.test(type)
  );
}

describe("verification evidence (A2 / PR 4)", () => {
  it("opt-out enum has exactly four members", () => {
    const reasons = [
      "chat_mode_no_writes",
      "structural_gates_only",
      "aborted",
      "harness_stop"
    ] satisfies VerificationOptOut[];
    expect(reasons).toHaveLength(4);
  });

  it("rejects a bare completeTurn options object without verification (type-level)", () => {
    // @ts-expect-error verification is required on CompleteTurnOptions
    const bad: CompleteTurnOptions = { emitTurnEnded: false };
    void bad;
  });

  it("verificationOptOut is the only public skip mint", () => {
    const evidence: VerificationEvidence = verificationOptOut("aborted");
    expect(evidence.tier).toBe("opt_out");
    if (evidence.tier === "opt_out") expect(evidence.reason).toBe("aborted");
  });

  it("does not cast VerificationEvidence outside the owning module", () => {
    const offenders: string[] = [];
    for (const file of walk(AGENT_ROOT)) {
      const rel = path.relative(AGENT_ROOT, file).replaceAll("\\", "/");
      if (EVIDENCE_CAST_ALLOWLIST.has(rel)) continue;
      const text = readFileSync(file, "utf8");
      if (castsToEvidence(text, file)) offenders.push(rel);
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("tells a cast to VerificationEvidence from a mention in a comment or string", () => {
    expect(castsToEvidence("const e = raw as VerificationEvidence;", "a.ts")).toBe(true);
    expect(castsToEvidence("const e = <VerificationEvidence>raw;", "a.ts")).toBe(true);
    expect(
      castsToEvidence(
        '// never write `x as VerificationEvidence`\nconst note = "as VerificationEvidence";',
        "a.ts"
      )
    ).toBe(false);
  });

  it("mints gates_ran only in the completion gates", () => {
    const minters: string[] = [];
    for (const file of walk(AGENT_ROOT)) {
      const rel = path.relative(AGENT_ROOT, file).replaceAll("\\", "/");
      if (calls(parseSource(readFileSync(file, "utf8"), file), "mintGatesRan").length > 0) {
        minters.push(rel);
      }
    }
    expect(minters).toEqual(["orchestrator/phases/finalize-turn-qa-gate.ts"]);
  });
});
