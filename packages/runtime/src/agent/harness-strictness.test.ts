import { describe, expect, it } from "vitest";

import { DEFAULT_GUARD_REGISTRY } from "./policy/guard-registry.js";
import { HarnessPolicyEngine } from "./policy/policy-engine.js";
import {
  armsModelTextHeuristics,
  designSkillsServeChat,
  resolveReasoningOnlyRetryLimits,
  RECOVERY_MODE_CLASSIFICATION,
  buildGuardEvidenceContext,
  isGuardEvidenceLive,
  isRecoveryModeEvidenceLive,
  resolveEffectiveGreenfieldStrictness,
  resolveEffectiveGuardTier,
  resolveEffectiveStrictness,
  resolveHarnessBudgetLimit,
  resolveHarnessContextStrictness,
  resolveSubAgentExploreBudgetForServingClass,
  shouldUseAdvisoryProjectMapLayout,
  applyThrashBumpToStrictness,
  formatGreenfieldBootstrapLayerBlock,
  shouldArmRecoveryMode
} from "./harness-strictness.js";
import type { RecoveryModeKind } from "./orchestrator/recovery-mode.js";

describe("remaining serving-class strictness contracts", () => {
  it("centralizes project-map and sub-agent adaptations", () => {
    expect(shouldUseAdvisoryProjectMapLayout("local_fragile")).toBe(false);
    expect(shouldUseAdvisoryProjectMapLayout("local_capable")).toBe(true);
    expect(shouldUseAdvisoryProjectMapLayout()).toBe(false);
    expect(resolveSubAgentExploreBudgetForServingClass("local_fragile")).toBe(3);
    expect(resolveSubAgentExploreBudgetForServingClass("hosted")).toBe(4);
  });
});

describe("resolveEffectiveStrictness", () => {
  it("always enforces universal guards", () => {
    expect(
      resolveEffectiveStrictness({
        domain: "guard",
        strictnessClass: "universal",
        servingClass: "hosted"
      })
    ).toBe("enforce");
  });

  it("evidence_gated is off until evidence is live", () => {
    expect(
      resolveEffectiveStrictness({
        domain: "greenfield",
        strictnessClass: "evidence_gated",
        servingClass: "local_fragile",
        evidenceLive: false
      })
    ).toBe("off");
    expect(
      resolveEffectiveStrictness({
        domain: "greenfield",
        strictnessClass: "evidence_gated",
        servingClass: "local_fragile",
        evidenceLive: true
      })
    ).toBe("enforce");
  });

  it("fragile_baseline is off on local_capable regardless of steer history (D4)", () => {
    for (const steerEmissions of [0, 3, 10]) {
      expect(
        resolveEffectiveStrictness({
          domain: "guard",
          strictnessClass: "fragile_baseline",
          servingClass: "local_capable",
          steerEmissions
        })
      ).toBe("off");
    }
  });

  it("fragile_baseline steers on fragile until escalation at threshold 2", () => {
    expect(
      resolveEffectiveStrictness({
        domain: "guard",
        strictnessClass: "fragile_baseline",
        servingClass: "local_fragile",
        steerEmissions: 0
      })
    ).toBe("steer");
    expect(
      resolveEffectiveStrictness({
        domain: "guard",
        strictnessClass: "fragile_baseline",
        servingClass: "local_fragile",
        steerEmissions: 1
      })
    ).toBe("steer");
    expect(
      resolveEffectiveStrictness({
        domain: "guard",
        strictnessClass: "fragile_baseline",
        servingClass: "local_fragile",
        steerEmissions: 2
      })
    ).toBe("enforce");
  });

  it("fragile_baseline matrix: steer-first then enforce per serving class", () => {
    const cases: Array<{
      servingClass: "local_fragile" | "local_capable" | "hosted";
      steerEmissions: number;
      expected: "enforce" | "steer" | "off";
    }> = [
      { servingClass: "local_fragile", steerEmissions: 0, expected: "steer" },
      { servingClass: "local_fragile", steerEmissions: 2, expected: "enforce" },
      { servingClass: "local_capable", steerEmissions: 0, expected: "off" },
      { servingClass: "local_capable", steerEmissions: 3, expected: "off" },
      { servingClass: "hosted", steerEmissions: 0, expected: "off" },
      { servingClass: "hosted", steerEmissions: 3, expected: "off" }
    ];
    for (const row of cases) {
      expect(
        resolveEffectiveStrictness({
          domain: "guard",
          strictnessClass: "fragile_baseline",
          servingClass: row.servingClass,
          steerEmissions: row.steerEmissions
        }),
        `${row.servingClass}@${row.steerEmissions}`
      ).toBe(row.expected);
    }
  });

  it("hosted turns fragile_baseline off regardless of steer history", () => {
    for (const steerEmissions of [0, 3, 10]) {
      expect(
        resolveEffectiveStrictness({
          domain: "guard",
          strictnessClass: "fragile_baseline",
          servingClass: "hosted",
          steerEmissions
        })
      ).toBe("off");
    }
  });
});

describe("resolveHarnessContextStrictness", () => {
  it("does not invent slices from greenfield classification (Tools-First Phase 2)", () => {
    expect(
      resolveHarnessContextStrictness({
        servingClass: "local_fragile",
        actClass: "greenfield_build",
        greenfield: true,
        largeTask: true,
        occupancy: "empty"
      })
    ).toEqual({
      bootstrapRecovery: "steer",
      forceToolOnSubmit: false
    });
    expect(
      resolveHarnessContextStrictness({
        servingClass: "hosted",
        actClass: "greenfield_build",
        greenfield: true,
        largeTask: true,
        occupancy: "empty"
      })
    ).toEqual({
      bootstrapRecovery: "off",
      forceToolOnSubmit: false
    });
    expect(
      resolveHarnessContextStrictness({
        servingClass: "local_capable",
        actClass: "bounded_act",
        greenfield: false,
        largeTask: false,
        occupancy: "existing"
      })
    ).toEqual({
      bootstrapRecovery: "off",
      forceToolOnSubmit: false
    });
  });

  it("keys fragile scaffold tier off occupancy, not actClass", () => {
    expect(
      resolveHarnessContextStrictness({
        servingClass: "local_fragile",
        actClass: "bounded_act",
        greenfield: false,
        largeTask: false,
        occupancy: "empty",
        userMessage: "what files are in this repo?"
      }).bootstrapRecovery
    ).toBe("steer");
    expect(
      resolveHarnessContextStrictness({
        servingClass: "local_fragile",
        actClass: "greenfield_build",
        greenfield: true,
        largeTask: true,
        occupancy: "existing",
        userMessage: "build a website from scratch"
      }).bootstrapRecovery
    ).toBe("off");
  });

  it("fragile greenfield scaffold tier does not depend on the stack named", () => {
    const catalog = resolveHarnessContextStrictness({
      servingClass: "local_fragile",
      actClass: "greenfield_build",
      greenfield: true,
      largeTask: false,
      occupancy: "empty",
      userMessage: "Create a Next.js app"
    });
    expect(catalog.bootstrapRecovery).toBe("steer");
    expect(catalog.forceToolOnSubmit).toBe(false);
    const elixir = resolveHarnessContextStrictness({
      servingClass: "local_fragile",
      actClass: "greenfield_build",
      greenfield: true,
      largeTask: false,
      occupancy: "empty",
      userMessage: "Build an Elixir Phoenix app"
    });
    expect(elixir.bootstrapRecovery).toBe("steer");
    expect(elixir.forceToolOnSubmit).toBe(false);
  });

  it("capable scaffold tier steers and hosted stays off", () => {
    const capable = resolveHarnessContextStrictness({
      servingClass: "local_capable",
      actClass: "greenfield_build",
      greenfield: true,
      largeTask: false,
      occupancy: "sparse",
      userMessage: "Create a Next.js app"
    });
    expect(capable.bootstrapRecovery).toBe("steer");
    expect(capable.forceToolOnSubmit).toBe(false);
    const hosted = resolveHarnessContextStrictness({
      servingClass: "hosted",
      actClass: "greenfield_build",
      greenfield: true,
      largeTask: false,
      occupancy: "empty",
      userMessage: "Create a Next.js app"
    });
    expect(hosted.bootstrapRecovery).toBe("off");
  });
});

describe("resolveEffectiveGreenfieldStrictness", () => {
  it("arms only on empty greenfield without bootstrap", () => {
    expect(
      resolveEffectiveGreenfieldStrictness({
        servingClass: "local_fragile",
        greenfieldMode: true,
        stackBootstrapped: false,
        occupancy: "empty"
      })
    ).toBe("enforce");
    expect(
      resolveEffectiveGreenfieldStrictness({
        servingClass: "hosted",
        greenfieldMode: true,
        stackBootstrapped: false,
        occupancy: "existing"
      })
    ).toBe("off");
  });

  it("stands down when scaffoldEstablished is true", () => {
    expect(
      resolveEffectiveGreenfieldStrictness({
        servingClass: "local_fragile",
        greenfieldMode: true,
        stackBootstrapped: false,
        scaffoldEstablished: true,
        occupancy: "empty"
      })
    ).toBe("off");
    expect(
      isGuardEvidenceLive("greenfield_bootstrap", {
        greenfieldMode: true,
        stackBootstrapped: false,
        scaffoldEstablished: true,
        occupancy: "empty"
      })
    ).toBe(false);
  });
});

describe("formatGreenfieldBootstrapLayerBlock", () => {
  it("uses strictness-aware guidance without duplicating recovery prose", () => {
    const block = formatGreenfieldBootstrapLayerBlock({ bootstrapRecovery: "steer" });
    expect(block).toContain("GREENFIELD SCAFFOLD");
    expect(block).toContain("workspace_bootstrap_stack");
    expect(block).not.toMatch(/Suggested stack/i);
    expect(block).not.toContain("Stacks include:");
    expect(block).not.toContain("[RECOVERY MODE:");
  });
});

describe("resolveEffectiveGuardTier", () => {
  it("returns null for hosted fragile_baseline steer guards", () => {
    const definition = DEFAULT_GUARD_REGISTRY.get("explore_budget")!;
    expect(
      resolveEffectiveGuardTier({
        definition,
        servingClass: "hosted"
      })
    ).toBeNull();
  });

  it("demotes a fragile recoverable_block to steer on fragile before escalation, off on capable", () => {
    const definition = {
      ...DEFAULT_GUARD_REGISTRY.get("workspace_create_existing")!,
      strictnessClass: "fragile_baseline" as const
    };
    expect(
      resolveEffectiveGuardTier({
        definition,
        servingClass: "local_fragile",
        steerEmissions: 0
      })
    ).toBe("steer");
    expect(
      resolveEffectiveGuardTier({
        definition,
        servingClass: "local_capable",
        steerEmissions: 0
      })
    ).toBeNull();
  });

  it("keeps deny tier on capable", () => {
    const definition = DEFAULT_GUARD_REGISTRY.get("path_boundary")!;
    expect(
      resolveEffectiveGuardTier({
        definition,
        servingClass: "hosted"
      })
    ).toBe("deny");
  });

  it("keeps project_map out of generic guard strictness", () => {
    expect(DEFAULT_GUARD_REGISTRY.has("project_map")).toBe(false);
  });

  it("never escalates a fail-open guard to a block in either serving regime", () => {
    const evidence = {
      greenfieldMode: true,
      stackBootstrapped: false,
      scaffoldEstablished: false,
      occupancy: "empty" as const
    };
    for (const guardId of ["explore_budget", "modified_read_loop"]) {
      for (const servingClass of ["local_fragile"] as const) {
        const engine = new HarnessPolicyEngine();
        const verdicts = Array.from(
          { length: 6 },
          () =>
            engine.evaluate({
              guardId,
              subject: "same-subject",
              refusal: { code: "test_guard", body: "heuristic interception" },
              remedy: { description: "act", verifiable: () => true },
              context: { servingClass, evidence }
            }).verdict.kind
        );
        expect(new Set(verdicts), `${guardId}@${servingClass}`).toEqual(new Set(["steer"]));
      }
    }
  });

  it("never promotes a steer-tier guard to a block, with or without a remedy", () => {
    for (const guardId of ["modified_read_loop", "explore_budget"]) {
      for (const servingClass of ["local_fragile"] as const) {
        for (const remedy of [undefined, { description: "act", verifiable: () => true }]) {
          const engine = new HarnessPolicyEngine();
          const decisions = Array.from({ length: 6 }, () =>
            engine.evaluate({
              guardId,
              subject: "src/a.ts",
              refusal: { code: "test_guard", body: "steer" },
              ...(remedy ? { remedy } : {}),
              context: { servingClass }
            })
          );
          const label = `${guardId}@${servingClass}${remedy ? "+remedy" : ""}`;
          expect(new Set(decisions.map((d) => d.verdict.kind)), label).toEqual(new Set(["steer"]));
          expect(engine.incidents(), label).toEqual([]);
        }
      }
    }
  });

  it("still escalates a remedied fragile recoverable_block guard after repeated steers", () => {
    DEFAULT_GUARD_REGISTRY.set("test_fragile_block", {
      id: "test_fragile_block",
      tier: "recoverable_block",
      stickyRecoverable: true,
      strictnessClass: "fragile_baseline",
      evidence: { kind: "incident", note: "test fixture" },
      description: "test fragile block"
    });
    try {
      const engine = new HarnessPolicyEngine();
      const verdicts = Array.from(
        { length: 4 },
        () =>
          engine.evaluate({
            guardId: "test_fragile_block",
            subject: "src/a.ts",
            refusal: { code: "test_guard", body: "recovery" },
            remedy: { description: "read then act", verifiable: () => true },
            context: { servingClass: "local_fragile" }
          }).verdict.kind
      );
      expect(verdicts).toEqual(["steer", "steer", "recoverable_block", "recoverable_block"]);
    } finally {
      DEFAULT_GUARD_REGISTRY.delete("test_fragile_block");
    }
  });
});

describe("applyThrashBumpToStrictness", () => {
  it("arms submit-start bootstrap recovery and a forced first tool call on thrash evidence", () => {
    const base = resolveHarnessContextStrictness({
      servingClass: "local_capable",
      actClass: "greenfield_build",
      greenfield: true,
      largeTask: false,
      occupancy: "empty"
    });
    expect(base.bootstrapRecovery).toBe("steer");
    const bumped = applyThrashBumpToStrictness(base, true);
    expect(bumped.bootstrapRecovery).toBe("steer");
    expect(bumped.forceToolOnSubmit).toBe(true);
  });

  it("turns bootstrap recovery on for a hosted greenfield only after thrash evidence", () => {
    const base = resolveHarnessContextStrictness({
      servingClass: "hosted",
      actClass: "greenfield_build",
      greenfield: true,
      largeTask: false,
      occupancy: "empty"
    });
    expect(base.bootstrapRecovery).toBe("off");
    const bumped = applyThrashBumpToStrictness(base, true);
    expect(bumped.bootstrapRecovery).toBe("steer");
  });

  it("leaves strictness unchanged when thrash bump is inactive", () => {
    const base = resolveHarnessContextStrictness({
      servingClass: "local_capable",
      actClass: "greenfield_build",
      greenfield: true,
      largeTask: false,
      occupancy: "empty"
    });
    expect(applyThrashBumpToStrictness(base, false)).toEqual(base);
  });
});

describe("resolveHarnessBudgetLimit", () => {
  it("scales explore budget by serving class", () => {
    expect(
      resolveHarnessBudgetLimit({
        kind: "explore_only",
        servingClass: "local_fragile",
        goal: "change"
      })
    ).toBe(5);
    expect(
      resolveHarnessBudgetLimit({
        kind: "explore_only",
        servingClass: "local_fragile",
        goal: "change",
        actClass: "bug_report"
      })
    ).toBe(12);
    expect(
      resolveHarnessBudgetLimit({
        kind: "explore_only",
        servingClass: "local_capable",
        goal: "change"
      })
    ).toBe(8);
    expect(
      resolveHarnessBudgetLimit({ kind: "explore_only", servingClass: "hosted", goal: "change" })
    ).toBe(10);
  });
});

describe("guard evidence keys", () => {
  it("greenfield bootstrap requires empty greenfield without stack", () => {
    expect(
      isGuardEvidenceLive("greenfield_bootstrap", {
        greenfieldMode: true,
        stackBootstrapped: false,
        occupancy: "empty"
      })
    ).toBe(true);
    expect(
      isGuardEvidenceLive(
        "greenfield_bootstrap",
        buildGuardEvidenceContext({
          greenfieldMode: true,
          stackBootstrapped: false,
          occupancy: "existing"
        })
      )
    ).toBe(false);
  });
});

describe("recovery mode classification inventory", () => {
  const kinds: RecoveryModeKind[] = [
    "explore_exhausted",
    "discovery_craft",
    "modified_read",
    "tool_cycle",
    "stream_retry",
    "chat_continuation",
    "precision_edit",
    "write_recovery",
    "text_only_plan",
    "failure_recovery",
    "provider_retry",
    "transport_retry",
    "open_work",
    "deliverable_fidelity",
    "verification_blocked",
    "verify_thrash",
    "greenfield_bootstrap",
    "background_wait"
  ];

  it("classifies every RecoveryModeKind", () => {
    for (const kind of kinds) {
      expect(RECOVERY_MODE_CLASSIFICATION[kind]?.kind).toBe(kind);
    }
  });

  it("requires structured evidence for every evidence-gated recovery kind", () => {
    const base = {
      requiredNextAction: "finish_with_done" as const,
      summary: "grounded recovery evidence",
      evidenceScope: "catalogued evidence",
      subjectPaths: ["src/app.ts"]
    };
    const context = {
      greenfieldMode: true,
      scaffoldEstablished: false,
      occupancy: "empty" as const,
      actClass: "bug_report" as const
    };
    const gatedKinds = Object.values(RECOVERY_MODE_CLASSIFICATION)
      .filter((row) => row.strictnessClass === "evidence_gated")
      .map((row) => row.kind);
    expect(gatedKinds).toHaveLength(6);
    for (const kind of gatedKinds) {
      expect(isRecoveryModeEvidenceLive({ ...base, kind }, context), kind).toBe(true);
      expect(
        isRecoveryModeEvidenceLive(
          {
            kind,
            requiredNextAction: base.requiredNextAction,
            summary: ""
          },
          {
            greenfieldMode: false,
            scaffoldEstablished: context.scaffoldEstablished,
            occupancy: context.occupancy
          }
        ),
        `${kind} without evidence`
      ).toBe(false);
    }
  });

  it("fragile crutches do not arm on capable by default", () => {
    expect(shouldArmRecoveryMode("precision_edit", "local_capable")).toBe(false);
    expect(shouldArmRecoveryMode("precision_edit", "hosted")).toBe(false);
    expect(shouldArmRecoveryMode("write_recovery", "local_capable")).toBe(false);
    expect(shouldArmRecoveryMode("write_recovery", "hosted")).toBe(false);
    expect(shouldArmRecoveryMode("text_only_plan", "hosted")).toBe(false);
    // D4: exploration policing and model-text heuristics are fragile-only.
    for (const kind of ["explore_exhausted", "modified_read", "discovery_craft"] as const) {
      expect(shouldArmRecoveryMode(kind, "local_capable"), kind).toBe(false);
      expect(shouldArmRecoveryMode(kind, "hosted"), kind).toBe(false);
      expect(shouldArmRecoveryMode(kind, "local_fragile"), kind).toBe(true);
    }
    // Evidence and safety still arm everywhere.
    expect(shouldArmRecoveryMode("verification_blocked", "hosted")).toBe(true);
    expect(shouldArmRecoveryMode("open_work", "hosted")).toBe(true);
  });

  it("model-text heuristics and long reasoning-only retries are fragile-only (D4)", () => {
    expect(armsModelTextHeuristics("local_fragile")).toBe(true);
    expect(armsModelTextHeuristics("local_capable")).toBe(false);
    expect(armsModelTextHeuristics("hosted")).toBe(false);
    expect(resolveReasoningOnlyRetryLimits("local_fragile")).toEqual({ window: 32, ceiling: 64 });
    expect(resolveReasoningOnlyRetryLimits("hosted")).toEqual({ window: 4, ceiling: 8 });
  });

  it("design pack skills answer a plain chat on a hosted endpoint only", () => {
    expect(designSkillsServeChat("hosted")).toBe(true);
    expect(designSkillsServeChat("local_capable")).toBe(false);
    expect(designSkillsServeChat("local_fragile")).toBe(false);
    expect(designSkillsServeChat(undefined)).toBe(false);
  });
});

describe("guard registry strictnessClass inventory", () => {
  it("every guard has a strictnessClass", () => {
    for (const [id, def] of DEFAULT_GUARD_REGISTRY) {
      expect(def.strictnessClass, id).toMatch(/^(universal|evidence_gated|fragile_baseline)$/);
    }
  });
});
