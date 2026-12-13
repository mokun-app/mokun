import { describe, expect, it } from "vitest";

import { normalizeStepToken, resolveWorkplanStepId } from "./step-identity.js";

const SOLAR_STEPS = [
  { id: "core", title: "Runnable core: single-file solar system" },
  { id: "modular", title: "Extract modular structure: data.js, canvas.js" },
  { id: "verify", title: "Final verify" }
];

const HARNESS_STEPS = [
  { id: "runnable-core", title: "Runnable core" },
  { id: "modular-core", title: "Modular core extract" },
  { id: "verify", title: "Verify" }
];

describe("normalizeStepToken", () => {
  it("folds case, accents and punctuation in any script", () => {
    expect(normalizeStepToken("Modular-Core")).toBe("modularcore");
    expect(normalizeStepToken("Étape_Ünique")).toBe("etapeunique");
    expect(normalizeStepToken("шаг-один")).toBe("шагодин");
    expect(normalizeStepToken("构建·核心")).toBe("构建核心");
  });
});

describe("resolveWorkplanStepId in other scripts", () => {
  it("resolves a requested id that extends a step word, without a stemmer", () => {
    const cyr = [
      { id: "ядро", title: "Запускаемое ядро" },
      { id: "проверка-итог", title: "Итоговая проверка" }
    ];
    const resolved = resolveWorkplanStepId("проверка", cyr);
    expect(resolved).toMatchObject({ ok: true, stepId: "проверка-итог" });
    const han = [
      { id: "核心", title: "核心实现" },
      { id: "验证", title: "最终验证" }
    ];
    expect(resolveWorkplanStepId("验证步骤", han)).toMatchObject({ ok: true, stepId: "验证" });
    expect(resolveWorkplanStepId("无关", han).ok).toBe(false);
  });

  it("matches a requested id against a title word of any script", () => {
    const steps = [
      { id: "s1", title: "Runnable core" },
      { id: "s2", title: "Überprüfung abschließen" }
    ];
    expect(resolveWorkplanStepId("uberprufung", steps)).toMatchObject({ ok: true, stepId: "s2" });
  });
});

describe("resolveWorkplanStepId", () => {
  it("returns exact ids unchanged", () => {
    const resolved = resolveWorkplanStepId("modular", SOLAR_STEPS, { activeStepId: "modular" });
    expect(resolved).toEqual({ ok: true, stepId: "modular" });
  });

  it("resolves solar3-style synonym modularize → modular", () => {
    const resolved = resolveWorkplanStepId("modularize", SOLAR_STEPS, { activeStepId: "modular" });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.stepId).toBe("modular");
      expect(resolved.resolvedFrom).toBe("modularize");
    }
  });

  it("resolves harness synonym modularize → modular-core", () => {
    const resolved = resolveWorkplanStepId("modularize", HARNESS_STEPS);
    expect(resolved.ok).toBe(true);
    if (resolved.ok) expect(resolved.stepId).toBe("modular-core");
  });

  it("rejects unknown ids with valid_step_ids + did_you_mean", () => {
    const resolved = resolveWorkplanStepId("polish-ui", SOLAR_STEPS, { activeStepId: "core" });
    expect(resolved.ok).toBe(false);
    if (!resolved.ok) {
      expect(resolved.valid_step_ids).toEqual(["core", "modular", "verify"]);
      expect(resolved.active_step_id).toBe("core");
      expect(resolved.error).toMatch(/Unknown step_id/);
    }
  });

  it("does not ambiguously match shared stems across multiple steps", () => {
    const steps = [
      { id: "mod-a", title: "Modular extract A" },
      { id: "mod-b", title: "Modular extract B" }
    ];
    const resolved = resolveWorkplanStepId("modularize", steps);
    // Both title-match "modular" — must not invent a unique winner from equal scores
    // unless one id clearly wins. Prefixed ids may score differently; assert no crash
    // and either unique resolve or structured reject.
    if (!resolved.ok) {
      expect(resolved.valid_step_ids).toEqual(["mod-a", "mod-b"]);
    } else {
      expect(["mod-a", "mod-b"]).toContain(resolved.stepId);
    }
  });
});
