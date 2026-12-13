/**
 * The guard registry as a machine-checked contract.
 *
 * Forward: a registered id that no code uses produces neither a trace row nor a
 * `GuardIncident`, so a false positive is undiagnosable from the outside.
 *
 * Reverse, which is worse: `getGuardDefinition` falls back to `tier: "steer"`
 * for an unknown id, and a `steer` verdict makes `applyPolicyGuard` return
 * **false** — the call executes. A typo in an id, or a new guard whose author
 * forgot the registry, disarms the guard silently.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { parseSource, propertyAssignments } from "../../../../../scripts/release/source-ast.mjs";
import { DEFAULT_GUARD_REGISTRY, getGuardDefinition } from "./guard-registry.js";
import { HarnessPolicyEngine } from "./policy-engine.js";
import { resolveEffectiveGuardTier } from "../harness-strictness.js";
import { resolveGuardPolicyAction } from "./pre-guard-policy.js";

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * Registered ids that legitimately have no user, each with its reason. A named
 * list, not a silent skip: an entry that stops being justified has to be
 * deleted here, where the next reader sees it.
 */
const UNUSED_BY_DESIGN: Record<string, string> = {
  explore_budget:
    'a verdict-only gate: the exploration voices ask previewAction("explore_budget") whether the policy acts, and the steer is a run-control rather than a recorded per-call verdict'
};

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "node_modules" || entry === "dist") continue;
      collectSourceFiles(full, out);
      continue;
    }
    if (!entry.endsWith(".ts")) continue;
    if (entry.endsWith(".test.ts")) continue;
    if (full.endsWith(path.join("policy", "guard-registry.ts"))) continue;
    out.push(full);
  }
  return out;
}

/** Every `guardId: "…"` literal and `getGuardDefinition("…")` argument in non-test runtime sources. */
function collectUsedGuardIds(): Map<string, string[]> {
  const used = new Map<string, string[]>();
  for (const file of collectSourceFiles(SRC_ROOT)) {
    const sf = parseSource(readFileSync(file, "utf8"), file);
    for (const { value } of propertyAssignments(sf, "guardId")) {
      if (!ts.isStringLiteralLike(value) || !/^[a-z_]+$/.test(value.text)) continue;
      const id = value.text;
      const where = used.get(id) ?? [];
      where.push(path.relative(SRC_ROOT, file));
      used.set(id, where);
    }
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "getGuardDefinition"
      ) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) {
          const where = used.get(arg.text) ?? [];
          where.push(path.relative(SRC_ROOT, file));
          used.set(arg.text, where);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return used;
}

describe("the guard registry and its users agree", () => {
  const used = collectUsedGuardIds();

  it("finds guard ids at all (the scan itself must not silently break)", () => {
    // Without this, a regex that stops matching turns both directions green.
    expect(used.size).toBeGreaterThan(12);
  });

  it("reads guardId assignments from code and not from comments or strings", () => {
    const sf = parseSource(
      [
        '// guardId: "commented"',
        "const note = 'guardId: \"quoted\"';",
        'const d = { guardId: "real_guard" };'
      ].join("\n"),
      "probe.ts"
    );
    expect(propertyAssignments(sf, "guardId").map(({ value }) => value.getText(sf))).toEqual([
      '"real_guard"'
    ]);
  });

  it("every guard declares strictnessClass", () => {
    for (const [id, def] of DEFAULT_GUARD_REGISTRY) {
      expect(def.strictnessClass, id).toMatch(/^(universal|evidence_gated|fragile_baseline)$/);
    }
  });

  it("every registered id is used by non-test code", () => {
    const orphans = [...DEFAULT_GUARD_REGISTRY.keys()].filter(
      (id) => !used.has(id) && !UNUSED_BY_DESIGN[id]
    );
    expect(orphans, "registered but nothing sets this guardId — the guard is invisible").toEqual(
      []
    );
  });

  it("a universal recoverable_block guard is sticky: a repeat must not demote the refusal to a steer", () => {
    // A non-sticky guard turns its 2nd block into a steer, and a steer lets the
    // call through — for a fail-closed guard that is the opposite of its row.
    const relaxable = [...DEFAULT_GUARD_REGISTRY.values()]
      .filter(
        (def) =>
          def.tier === "recoverable_block" &&
          def.strictnessClass === "universal" &&
          !def.stickyRecoverable
      )
      .map((def) => def.id);
    expect(relaxable).toEqual([]);
  });

  it.each(["tabular_read_redirect", "renderer_owned_write"])(
    "%s keeps blocking on a repeat for the same subject without a relax incident",
    (guardId) => {
      const engine = new HarnessPolicyEngine();
      const input = {
        guardId,
        subject: "data/table.csv",
        refusal: { code: "test_guard", body: "redirected" },
        remedy: { description: "use the owning route", verifiable: () => true }
      };
      expect(engine.evaluate(input).verdict.kind).toBe("recoverable_block");
      expect(engine.evaluate(input).verdict.kind).toBe("recoverable_block");
      expect(engine.incidents()).toEqual([]);
    }
  );

  it("has no call-time scaffold guard: installs and hand-written manifests are ordinary actions", () => {
    expect(DEFAULT_GUARD_REGISTRY.has("greenfield_bootstrap")).toBe(false);
  });

  it("the exception list has no stale entries", () => {
    const stale = Object.keys(UNUSED_BY_DESIGN).filter(
      (id) => !DEFAULT_GUARD_REGISTRY.has(id) || used.has(id)
    );
    expect(stale, "documented as unused but now registered-and-used, or gone").toEqual([]);
  });

  it("every used id is registered", () => {
    // The silent one: an unregistered id resolves to `tier: "steer"`, and a steer
    // verdict lets the call through. A deny-tier guard disarms itself.
    const unregistered = [...used.entries()]
      .filter(([id]) => !DEFAULT_GUARD_REGISTRY.has(id))
      .map(([id, files]) => `${id} (${files.join(", ")})`);
    expect(unregistered, "used as guardId but missing from the registry").toEqual([]);
  });

  it("has no router-era alias left (router modes were removed)", () => {
    expect(DEFAULT_GUARD_REGISTRY.has("router_exploration")).toBe(false);
    expect(getGuardDefinition("router_exploration").unregistered).toBe(true);
  });

  it("resolves an unknown id to a guard that never intervenes, reported once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const id = "typo_guard_once";
      const definition = getGuardDefinition(id);
      getGuardDefinition(id);
      expect(definition.unregistered).toBe(true);
      for (const servingClass of ["local_fragile", "local_capable", "hosted"] as const) {
        expect(resolveEffectiveGuardTier({ definition, servingClass })).toBeNull();
      }
      expect(resolveGuardPolicyAction({ verdict: null, guardId: id })).toBe("allow");
      const reports = warn.mock.calls.filter((call) =>
        String(call[0]).includes("guard-registry.unregistered:typo_guard_once")
      );
      expect(reports).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});
