import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HarnessPolicyEngine } from "./policy-engine.js";
import { DEFAULT_GUARD_REGISTRY } from "./guard-registry.js";
import type { GuardEvaluationInput } from "./policy-engine.js";

/** Fragile steer-first ladder: burn two steers before recoverable_block arms. */
function escalateToRecoverableBlock(engine: HarnessPolicyEngine, input: GuardEvaluationInput) {
  expect(engine.evaluate(input).verdict.kind).toBe("steer");
  expect(engine.evaluate(input).verdict.kind).toBe("steer");
  return engine.evaluate(input);
}

/** The registry currently ships no nudge-tier guard; tests register one to exercise the tier. */
function withTestNudgeGuard<T>(fn: () => T): T {
  DEFAULT_GUARD_REGISTRY.set("test_nudge", {
    id: "test_nudge",
    tier: "nudge",
    strictnessClass: "fragile_baseline",
    evidence: { kind: "incident", note: "test fixture" },
    description: "test nudge"
  });
  try {
    return fn();
  } finally {
    DEFAULT_GUARD_REGISTRY.delete("test_nudge");
  }
}

/** Ids these tests exercise as steer-tier fragile-baseline guards; the shipped registry does not carry them. */
const STEER_FIXTURE_IDS = ["slice_scope", "greenfield_bootstrap"] as const;

describe("HarnessPolicyEngine", () => {
  beforeAll(() => {
    for (const id of STEER_FIXTURE_IDS) {
      DEFAULT_GUARD_REGISTRY.set(id, {
        id,
        tier: "steer",
        strictnessClass: "fragile_baseline",
        evidence: { kind: "unmeasured", note: "test fixture" },
        description: "test steer guard"
      });
    }
  });
  afterAll(() => {
    for (const id of STEER_FIXTURE_IDS) DEFAULT_GUARD_REGISTRY.delete(id);
  });

  it("never turns a steer-tier guard into a block", () => {
    const engine = new HarnessPolicyEngine();
    expect(
      engine.evaluate({
        guardId: "slice_scope",
        subject: "src/a.ts",
        refusal: { code: "test_guard", body: "outside slice" },
        context: { servingClass: "local_fragile" }
      }).verdict.kind
    ).toBe("steer");
  });

  it("renders a steer or nudge verdict as guidance from the typed refusal", () =>
    withTestNudgeGuard(() => {
      const engine = new HarnessPolicyEngine();
      const steer = engine.evaluate({
        guardId: "modified_read_loop",
        subject: "src/new.ts",
        refusal: { code: "project_map", body: "plan the path first" },
        context: { servingClass: "local_fragile" }
      });
      const nudge = engine.evaluate({
        guardId: "test_nudge",
        subject: "Foo",
        refusal: { code: "impact", body: "inspect downstream callers" }
      });
      expect(steer.verdict.kind).toBe("steer");
      if (steer.verdict.kind === "steer") {
        expect(steer.verdict.note).toBe("[GUIDANCE: project_map] plan the path first");
        expect(steer.verdict.note).not.toContain("[BLOCKED:");
      }
      expect(nudge.verdict.kind).toBe("nudge");
      if (nudge.verdict.kind === "nudge") {
        expect(nudge.verdict.systemNote).toBe("[GUIDANCE: impact] inspect downstream callers");
        expect(nudge.verdict.systemNote).not.toContain("[BLOCKED:");
      }
    }));

  it("stickyRecoverable never demotes when set on a guard", () => {
    DEFAULT_GUARD_REGISTRY.set("test_sticky_block", {
      id: "test_sticky_block",
      tier: "recoverable_block",
      stickyRecoverable: true,
      strictnessClass: "fragile_baseline",
      evidence: { kind: "incident", note: "test fixture" },
      description: "test sticky"
    });
    try {
      const engine = new HarnessPolicyEngine();
      const input = {
        guardId: "test_sticky_block",
        subject: "js/engine/input.js",
        refusal: { code: "test_guard", body: "sticky test" },
        remedy: { description: "retry", verifiable: () => true }
      };
      expect(escalateToRecoverableBlock(engine, input).verdict.kind).toBe("recoverable_block");
      expect(engine.evaluate(input).verdict.kind).toBe("recoverable_block");
      expect(engine.incidents()).toEqual([]);
    } finally {
      DEFAULT_GUARD_REGISTRY.delete("test_sticky_block");
    }
  });

  it("demotes the second verified recoverable block for one subject", () => {
    const engine = new HarnessPolicyEngine();
    // Use a non-sticky recoverable guard so demotion remains testable.
    DEFAULT_GUARD_REGISTRY.set("test_demote_block", {
      id: "test_demote_block",
      tier: "recoverable_block",
      strictnessClass: "fragile_baseline",
      evidence: { kind: "incident", note: "test fixture" },
      description: "test demote"
    });
    try {
      const input = {
        guardId: "test_demote_block",
        subject: "src/a.ts",
        refusal: { code: "test_guard", body: "read with anchors first" },
        remedy: { description: "anchored read", verifiable: () => true }
      };
      expect(escalateToRecoverableBlock(engine, input).verdict.kind).toBe("recoverable_block");
      expect(engine.evaluate(input).verdict.kind).toBe("steer");
      expect(engine.incidents()).toEqual([
        expect.objectContaining({ reason: "repeated_recoverable_block" })
      ]);
    } finally {
      DEFAULT_GUARD_REGISTRY.delete("test_demote_block");
    }
  });

  it("keeps sticky recoverable guards blocked across repeats", () => {
    const engine = new HarnessPolicyEngine();
    DEFAULT_GUARD_REGISTRY.set("test_sticky_block", {
      id: "test_sticky_block",
      tier: "recoverable_block",
      stickyRecoverable: true,
      strictnessClass: "fragile_baseline",
      evidence: { kind: "incident", note: "test fixture" },
      description: "test sticky"
    });
    try {
      const input = {
        guardId: "test_sticky_block",
        subject: "src/a.ts",
        refusal: { code: "test_guard", body: "refused" },
        remedy: { description: "read first", verifiable: () => true }
      };
      expect(escalateToRecoverableBlock(engine, input).verdict.kind).toBe("recoverable_block");
      expect(engine.evaluate(input).verdict.kind).toBe("recoverable_block");
      expect(engine.evaluate(input).verdict.kind).toBe("recoverable_block");
      expect(engine.incidents()).toEqual([]);
    } finally {
      DEFAULT_GUARD_REGISTRY.delete("test_sticky_block");
    }
  });

  it("demotes unverifiable recoverable blocks immediately", () => {
    const engine = new HarnessPolicyEngine();
    const decision = engine.evaluate({
      guardId: "verify_repeat_cached",
      subject: "src/a.ts",
      refusal: { code: "test_guard", body: "recover" },
      remedy: { description: "unknown", verifiable: () => false }
    });
    expect(decision.verdict.kind).toBe("steer");
    expect(decision.incident?.reason).toBe("unverifiable_remedy");
  });

  it("resets the L4 repeat count when evidence for the same subject changes", () => {
    DEFAULT_GUARD_REGISTRY.set("test_demote_block", {
      id: "test_demote_block",
      tier: "recoverable_block",
      strictnessClass: "fragile_baseline",
      evidence: { kind: "incident", note: "test fixture" },
      description: "test demote"
    });
    try {
      const engine = new HarnessPolicyEngine();
      const first = {
        guardId: "test_demote_block",
        subject: "index.html",
        refusal: { code: "test_guard", body: "verify first" },
        evidenceKey: "unverified",
        remedy: { description: "verify", verifiable: () => true }
      };
      expect(escalateToRecoverableBlock(engine, first).verdict.kind).toBe("recoverable_block");
      expect(engine.evaluate({ ...first, evidenceKey: "stale-screenshot" }).verdict.kind).toBe(
        "recoverable_block"
      );
      expect(engine.evaluate({ ...first, evidenceKey: "stale-screenshot" }).verdict.kind).toBe(
        "steer"
      );
    } finally {
      DEFAULT_GUARD_REGISTRY.delete("test_demote_block");
    }
  });

  it("never demotes deny or authorization verdicts", () => {
    const engine = new HarnessPolicyEngine();
    for (let i = 0; i < 3; i++) {
      expect(
        engine.evaluate({
          guardId: "skill_package_scope",
          subject: "skill",
          refusal: { code: "test_guard", body: "forbidden" }
        }).verdict.kind
      ).toBe("deny");
      expect(
        engine.evaluate({
          guardId: "permission_gate",
          subject: "shell",
          refusal: { code: "test_guard", body: "approve" }
        }).verdict.kind
      ).toBe("await_authorization");
    }
  });

  it("writes the blocked head for a deny verdict from the same typed refusal", () => {
    const decision = new HarnessPolicyEngine().evaluate({
      guardId: "skill_package_scope",
      subject: "skill",
      refusal: { code: "skill_package_scope", body: "The package is read-only." }
    });
    expect(decision.verdict).toEqual({
      kind: "deny",
      reason: "[BLOCKED: skill_package_scope] The package is read-only."
    });
  });

  it("deduplicates nudges by guard and subject", () =>
    withTestNudgeGuard(() => {
      const sink = vi.fn();
      const engine = new HarnessPolicyEngine(sink);
      expect(
        engine.evaluate({
          guardId: "test_nudge",
          subject: "Foo",
          refusal: { code: "test_guard", body: "inspect impact" }
        }).verdict.kind
      ).toBe("nudge");
      expect(
        engine.evaluate({
          guardId: "test_nudge",
          subject: "Foo",
          refusal: { code: "test_guard", body: "inspect impact" }
        }).verdict.kind
      ).toBe("pass");
      expect(sink).toHaveBeenCalledTimes(2);
    }));

  it("shortens steer notes when steering is minimal (L9)", () => {
    const engine = new HarnessPolicyEngine();
    engine.setSteering("minimal");
    const longNote = `${"x".repeat(200)}\nsecond line that should be dropped`;
    const decision = engine.evaluate({
      guardId: "slice_scope",
      subject: "src/a.ts",
      refusal: { code: "test_guard", body: longNote },
      context: { servingClass: "local_fragile" }
    });
    expect(decision.verdict.kind).toBe("steer");
    if (decision.verdict.kind === "steer") {
      expect(decision.verdict.note.length).toBeLessThanOrEqual(160);
      expect(decision.verdict.note).not.toContain("second line");
    }
  });

  it("passes evidence_gated guards on hosted when evidence is absent", () => {
    const engine = new HarnessPolicyEngine();
    const decision = engine.evaluate({
      guardId: "greenfield_bootstrap",
      subject: "package.json",
      refusal: { code: "test_guard", body: "bootstrap first" },
      remedy: { description: "bootstrap", verifiable: () => true },
      context: { servingClass: "hosted", evidence: { greenfieldMode: false } }
    });
    expect(decision.verdict.kind).toBe("pass");
  });

  it("does not arm per-call evidence guards without their detector fact", () => {
    const engine = new HarnessPolicyEngine();
    const remedy = { description: "repair", verifiable: () => true };
    for (const guardId of ["workspace_create_existing"]) {
      const decision = engine.evaluate({
        guardId,
        subject: "subject",
        refusal: { code: "test_guard", body: "guard" },
        remedy,
        context: { servingClass: "local_fragile" }
      });
      expect(decision.verdict.kind, guardId).toBe("pass");
    }
  });

  it("steers greenfield bootstrap while scaffold is absent — bootstrap-forcing fails open", () => {
    const engine = new HarnessPolicyEngine();
    const decision = engine.evaluate({
      guardId: "greenfield_bootstrap",
      subject: "workspace-bootstrap",
      refusal: { code: "test_guard", body: "bootstrap first" },
      remedy: { description: "bootstrap or write a manifest", verifiable: () => true },
      context: {
        servingClass: "local_fragile",
        evidence: {
          greenfieldMode: true,
          scaffoldEstablished: false,
          occupancy: "empty"
        }
      }
    });
    expect(decision.verdict.kind).toBe("steer");
  });

  it("passes fragile_baseline steer guards on hosted without escalation", () => {
    const engine = new HarnessPolicyEngine();
    const decision = engine.evaluate({
      guardId: "explore_budget",
      subject: "coder",
      refusal: { code: "test_guard", body: "explore limit" },
      context: { servingClass: "hosted" }
    });
    expect(decision.verdict.kind).toBe("pass");
  });
});

describe("sticky recoverable blocks get one exit lane (G3)", () => {
  const stickyInput = {
    guardId: "workspace_create_existing",
    subject: "src/a.ts",
    refusal: { code: "test_guard", body: "refused" },
    remedy: { description: "edit the existing file", verifiable: () => true },
    context: { evidence: { existingTarget: true } }
  };

  it("keeps blocking for the first three identical rejections", () => {
    const engine = new HarnessPolicyEngine();
    for (let i = 0; i < 3; i++) {
      expect(engine.evaluate(stickyInput).verdict.kind).toBe("recoverable_block");
    }
    expect(engine.incidents()).toHaveLength(0);
  });

  it("grants exactly one guidance pass on the fourth, then blocks again", () => {
    const engine = new HarnessPolicyEngine();
    for (let i = 0; i < 3; i++) engine.evaluate(stickyInput);

    const granted = engine.evaluate(stickyInput);
    expect(granted.verdict.kind).toBe("steer");
    expect(granted.incident?.reason).toBe("sticky_exit_lane_granted");

    // The brake is still a brake.
    expect(engine.evaluate(stickyInput).verdict.kind).toBe("recoverable_block");
    expect(engine.incidents()).toHaveLength(1);
  });

  it("keeps the lane per subject — file B does not spend file A's grant", () => {
    const engine = new HarnessPolicyEngine();
    for (let i = 0; i < 4; i++) engine.evaluate(stickyInput);
    const other = { ...stickyInput, subject: "src/b.ts" };
    expect(engine.evaluate(other).verdict.kind).toBe("recoverable_block");
  });

  it("never grants the exit lane to a universal security guard", () => {
    DEFAULT_GUARD_REGISTRY.set("test_universal_sticky_block", {
      id: "test_universal_sticky_block",
      tier: "recoverable_block",
      stickyRecoverable: true,
      strictnessClass: "universal",
      evidence: { kind: "incident", note: "test fixture" },
      description: "test universal security guard"
    });
    try {
      const engine = new HarnessPolicyEngine();
      const input = {
        guardId: "test_universal_sticky_block",
        subject: "external-instruction",
        refusal: { code: "test_guard", body: "untrusted external instruction" },
        remedy: { description: "re-state intent", verifiable: () => true }
      };
      for (let i = 0; i < 6; i++) {
        expect(engine.evaluate(input).verdict.kind).toBe("recoverable_block");
      }
      expect(engine.incidents()).toEqual([]);
    } finally {
      DEFAULT_GUARD_REGISTRY.delete("test_universal_sticky_block");
    }
  });
});
