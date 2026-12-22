import { describe, expect, it } from "vitest";

import {
  CODE_DEFAULT_DEFERRED_TOOLS,
  CODE_DEMAND_ONLY_TOOLS,
  CODE_MICRO_CORE_TOOLS,
  CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS,
  CODE_MODE_NON_CODING_EXCLUSIONS,
  CODE_PLANNING_TOOLS,
  CODE_VERIFY_PIN_TOOLS,
  resolveCodeDeferredToolNames,
  resolveCodeMicroCorePins,
  resolveFullCodeSurfacePins
} from "./code-surface-policy.js";
import * as codeSurfacePolicy from "./code-surface-policy.js";
import { WRITE_GATED_VERIFIER_WIRE_TOOLS } from "./harness-check-plan.js";

describe("code-surface-policy", () => {
  it("pins the coding micro-core when tools are available", () => {
    const pins = resolveCodeMicroCorePins([
      ...CODE_MICRO_CORE_TOOLS,
      "create_presentation",
      "shell_wait"
    ]);
    expect(pins).toEqual(
      expect.arrayContaining(["workspace_read", "workspace_search", "shell_exec"])
    );
    expect(pins).toEqual(expect.arrayContaining([...WRITE_GATED_VERIFIER_WIRE_TOOLS]));
    expect(pins).not.toContain("shell_wait");
    expect(pins).not.toContain("create_presentation");
  });

  it("names only wire tools in the micro-core, never legacy scan frontdoors", () => {
    for (const legacy of CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS) {
      expect(CODE_MICRO_CORE_TOOLS as readonly string[]).not.toContain(legacy);
    }
    expect(CODE_MICRO_CORE_TOOLS).not.toContain("workspace_quality_scan");
    expect(CODE_MICRO_CORE_TOOLS).toContain("workspace_verify_project");
  });

  it("cold-pins the complete code families with no query input", () => {
    const pins = resolveFullCodeSurfacePins();
    expect(pins.planningPins).toEqual([...CODE_PLANNING_TOOLS]);
    expect([...pins.verifyPins].sort()).toEqual([...CODE_VERIFY_PIN_TOOLS].sort());
    expect(pins.verifyPins).toContain("workspace_verify_project");
    expect(pins.verifyPins).toContain("workspace_browser_verify");
    expect(pins.runtimePins).toEqual(["web_fetch", "shell_start"]);
    expect(pins.demandPins).toEqual(["run_analysis"]);
    for (const chatOnly of [
      "create_whiteboard_artifact",
      "validate_artifact",
      "create_artifact",
      "create_document",
      "create_spreadsheet",
      "create_presentation"
    ]) {
      expect(pins.demandPins).not.toContain(chatOnly);
    }
    expect(resolveFullCodeSurfacePins()).toEqual(pins);
  });

  it("keeps workspace writes distinct from demand-only analysis tools", () => {
    expect(CODE_DEMAND_ONLY_TOOLS.has("workspace_create")).toBe(false);
    expect(CODE_DEMAND_ONLY_TOOLS.has("workspace_append")).toBe(false);
    expect(CODE_DEMAND_ONLY_TOOLS.has("create_presentation")).toBe(false);
    expect(CODE_DEMAND_ONLY_TOOLS.has("run_analysis")).toBe(true);
    for (const name of CODE_DEMAND_ONLY_TOOLS) {
      expect(CODE_MODE_NON_CODING_EXCLUSIONS.has(name)).toBe(false);
    }
  });

  it("excludes the legacy shell lifecycle names in favor of shell_task", () => {
    for (const name of ["shell_read", "shell_wait", "shell_stdin", "shell_kill", "shell_list"]) {
      expect(CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS.has(name)).toBe(true);
    }
    expect(CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS.has("shell_task")).toBe(false);
  });

  it("has no query-intent pin helpers left (the pool is not routed by phrasing)", () => {
    const exported = Object.keys(codeSurfacePolicy);
    for (const removed of [
      "resolveCodeSurfacePins",
      "filterCodeRouterPool",
      "isCodeVerifyIntent",
      "isCodePlanningIntent",
      "isCodePlanningIntentFromHarness",
      "wantsCodeWebFetch",
      "wantsCodeShellStart",
      "CODE_BACKGROUND_SHELL_INTENT_RE",
      "CODE_VERIFY_INTENT_RE",
      "CODE_SHELL_LIFECYCLE_TOOLS"
    ]) {
      expect(exported).not.toContain(removed);
    }
  });

  it("defers the code long tail and offers notebook_edit when the session starts with a notebook", () => {
    expect([...resolveCodeDeferredToolNames({ hasNotebooks: false })].sort()).toEqual(
      [...CODE_DEFAULT_DEFERRED_TOOLS].sort()
    );
    const withNotebook = resolveCodeDeferredToolNames({ hasNotebooks: true });
    expect(withNotebook.has("notebook_edit")).toBe(false);
    expect(withNotebook.has("deep_research")).toBe(true);
  });

  it("never defers a pinned code tool: harness voices name them unconditionally", () => {
    const pinned = new Set<string>([
      ...CODE_MICRO_CORE_TOOLS,
      ...CODE_PLANNING_TOOLS,
      ...CODE_DEMAND_ONLY_TOOLS
    ]);
    for (const name of CODE_DEFAULT_DEFERRED_TOOLS) expect(pinned.has(name), name).toBe(false);
  });
});
