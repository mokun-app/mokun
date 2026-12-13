import { describe, expect, it } from "vitest";

import { DEFAULT_GUARD_REGISTRY } from "../policy/guard-registry.js";
import { buildVerifyThrashRecoveryMode } from "../behavioral-bug-policy.js";
import { buildDiscoveryCraftRecoveryMode } from "./discovery-craft-policy.js";
import {
  browseStallWriteMode,
  buildExploreRecoveryMode,
  buildGreenfieldBootstrapRecoveryMode,
  buildModifiedReadRecoveryMode,
  buildNoMutateToolCycleRecoveryMode
} from "./recovery-mode-builders.js";
import type { RecoveryModeState } from "./recovery-mode.js";

describe("buildNoMutateToolCycleRecoveryMode", () => {
  it("requires a final answer and forbids repeating read-only tools", () => {
    const mode = buildNoMutateToolCycleRecoveryMode("Agent kept refetching the same docs.", [
      "web_fetch",
      "web_fetch"
    ]);
    expect(mode.requiredNextAction).toBe("answer_from_reasoning");
    expect(mode.forbiddenPatterns).toContain("calling web_fetch again");
    expect(mode.allowedToolFamilies).toEqual(["final answer"]);
  });
});

/**
 * A fail-open guard never blocks (guard-registry `failOpen`), so the mode it
 * serves must not tell the model its call was blocked, rejected or refused, nor
 * that some retry is "exhausted". Every fail-open guard is listed here with the
 * modes it can serve; a new fail-open guard fails the registry check until its
 * modes are added.
 */
describe("fail-open guards' RecoveryMode copy never claims a block", () => {
  const discoveryRegistry = ["workspace_search_structural", "search_project_knowledge"];
  const exploreVariants = (["change", "investigate"] as const).map((goal) =>
    buildExploreRecoveryMode(5, goal)
  );
  const craft = buildDiscoveryCraftRecoveryMode("src/app.ts", discoveryRegistry);
  const FAIL_OPEN_GUARD_MODES: Record<string, RecoveryModeState[]> = {
    explore_budget: [...exploreVariants, craft, browseStallWriteMode(craft)],
    modified_read_loop: (["replace", "whole", "hashline"] as const).map((format) =>
      buildModifiedReadRecoveryMode(["src/a.ts"], format)
    ),
    verify_thrash_read_first: [
      buildVerifyThrashRecoveryMode(),
      buildVerifyThrashRecoveryMode({ htmlPath: "index.html" }),
      buildVerifyThrashRecoveryMode({ ladderSatisfied: true, htmlPath: "index.html" })
    ]
  };
  // Not a guard any more: armed only at submit start on thrash evidence, but the
  // same copy rule applies — steering must never claim a block.
  const STEER_ONLY_MODES: Record<string, RecoveryModeState[]> = {
    greenfield_bootstrap: [
      buildGreenfieldBootstrapRecoveryMode(),
      buildGreenfieldBootstrapRecoveryMode({ bootstrapRecovery: "off" })
    ]
  };

  it("lists exactly the registry's fail-open guards", () => {
    const failOpen = [...DEFAULT_GUARD_REGISTRY.values()]
      .filter((definition) => definition.failOpen === true)
      .map((definition) => definition.id)
      .sort();
    expect(Object.keys(FAIL_OPEN_GUARD_MODES).sort()).toEqual(failOpen);
  });

  it.each(Object.entries({ ...FAIL_OPEN_GUARD_MODES, ...STEER_ONLY_MODES }))(
    "%s",
    (_guardId, modes) => {
      for (const mode of modes) {
        const copy = [
          mode.summary,
          mode.exitCondition,
          ...(mode.forbiddenPatterns ?? []),
          ...(mode.allowedToolFamilies ?? [])
        ].join("\n");
        expect(copy).not.toMatch(/\b(?:blocked|rejected|refused|refusing|disabled|exhausted)\b/i);
      }
    }
  );
});

describe("buildExploreRecoveryMode for a bug report", () => {
  it("asks for a tested hypothesis, not an edit, when the re-reads found no cause", () => {
    const mode = buildExploreRecoveryMode(12, "change", "bug_report");
    expect(mode.requiredNextAction).toBe("switch_tool_or_strategy");
    expect(mode.exitCondition).toContain("hypothesis");
    expect(mode.suggestedTools).toEqual(["shell_exec"]);
  });

  it("keeps the edit exit for a change that is not a bug hunt", () => {
    expect(buildExploreRecoveryMode(5, "change", "bounded_act").requiredNextAction).toBe(
      "write_known_path"
    );
  });
});
