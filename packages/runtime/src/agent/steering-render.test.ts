import { describe, expect, it } from "vitest";
import {
  formatSteeringGuidance,
  MINIMAL_STEER_CHARS,
  renderBlockedRefusal,
  renderRecoveryModeMessage,
  renderRecoveryModeMessageWithEvidence,
  renderRefusalForVerdict,
  type PolicyRefusal
} from "./steering-render.js";
import { classifyToolResultOutcome } from "./tool-result-outcome.js";
import { buildSkillOffScopeDeliverableRefusal } from "../skills/skill-workspace-policy.js";
import { buildHarnessOwnedPathRefusal } from "./policy/harness-owned-path-messages.js";
import { buildOutsideWorkspaceRefusal } from "./policy/path-boundary-roots.js";
import { buildCreateTargetExistsRefusal } from "./orchestrator/create-on-existing-policy.js";
import { buildTabularReadRefusal } from "./orchestrator/tabular-bulk-read.js";
import { refusalFromMode, renderSteerNote } from "./orchestrator/recovery-mode.js";
import { latinEquivalentLength } from "../utils/text-segmentation.js";
import { buildWriteRecoveryMode } from "./orchestrator/recovery-mode.js";

describe("steering-render", () => {
  it("shortens guidance under minimal steering", () => {
    const long = [
      "Line one stays.",
      "This is a very long second paragraph that should be dropped when steering is minimal because capable models parrot verbose control prose into the answer channel."
    ].join("\n");
    expect(formatSteeringGuidance(long, "verbose")).toBe(long.trim());
    expect(formatSteeringGuidance(long, "minimal")).toBe("Line one stays.");
  });

  it("renders a compact RecoveryMode contract under minimal steering", () => {
    const mode = buildWriteRecoveryMode("src/a.ts");
    const verbose = renderRecoveryModeMessage(mode, "verbose");
    const minimal = renderRecoveryModeMessage(mode, "minimal");
    expect(verbose).toContain(mode.summary);
    // The cause stays, bounded to its first sentence; tool lists do not.
    expect(minimal).toContain(mode.summary);
    expect(minimal).not.toContain("Suggested tools");
    expect(minimal).toContain(`[RECOVERY MODE: ${mode.kind}]`);
    expect(minimal).toContain("Required next action: finish the interrupted write.");
    expect(verbose).toContain("Required next action: finish the interrupted write.");
    // The enum id is telemetry; the model reads the sentence only.
    expect(verbose).not.toContain(mode.requiredNextAction);
    expect(verbose).not.toContain("Allowed tool families");
    expect(minimal).toContain(`Exit condition: ${mode.exitCondition}`);
  });
});

describe("recovery evidence under minimal steering", () => {
  it("keeps the whole evidence, not only its first line", () => {
    const evidence =
      "$ swift test\nerror: Sources/App/Main.swift:9:8 unable to resolve module dependency\nerror: Build failed";
    const text = renderRecoveryModeMessageWithEvidence(
      {
        kind: "verification_blocked",
        summary: "Tests affected by your changes fail.",
        requiredNextAction: "fix_verification_failures",
        exitCondition: "the cited verification blockers are fixed"
      },
      evidence,
      "minimal"
    );
    expect(text).toContain("unable to resolve module dependency");
    expect(text).toContain("Build failed");
    // The evidence names the cause, so the summary sentence is not repeated.
    expect(text).not.toContain("Tests affected by your changes fail.");
  });

  it("names the cause when no evidence follows", () => {
    const text = renderRecoveryModeMessage(
      {
        kind: "tool_cycle",
        summary: "You repeated the exact same tool call 2 times. The last result was: …",
        requiredNextAction: "switch_tool_or_strategy",
        exitCondition: "the next turn uses a different tool or strategy"
      },
      "minimal"
    );
    expect(text).toContain("You repeated the exact same tool call 2 times.");
    expect(text).not.toContain("The last result was");
  });
});

describe("minimal steering budget across scripts", () => {
  it.each([
    ["Latin", "abc def ghi "],
    ["Han", "请先阅读文件然后修改"],
    ["Cyrillic", "сначала прочитайте файл "]
  ])(
    "cuts a first line of %s text on a character boundary within the Latin-equivalent budget",
    (_s, unit) => {
      const note = `${unit.repeat(80)}\nsecond line`;
      const out = formatSteeringGuidance(note, "minimal");
      expect(out.endsWith("…")).toBe(true);
      expect(out).not.toContain("second line");
      expect(out).not.toMatch(/[\uD800-\uDBFF]…$/);
      expect(latinEquivalentLength(out)).toBeLessThanOrEqual(MINIMAL_STEER_CHARS + 1);
    }
  );
});

describe("refusal rendering", () => {
  const refusal: PolicyRefusal = { code: "outside_workspace", body: "Write inside the project." };

  it("lets the verdict decide the head", () => {
    for (const kind of ["deny", "recoverable_block", "await_authorization"] as const) {
      expect(renderRefusalForVerdict(kind, refusal)).toBe(
        "[BLOCKED: outside_workspace] Write inside the project."
      );
    }
    for (const kind of ["steer", "nudge"] as const) {
      expect(renderRefusalForVerdict(kind, refusal)).toBe(
        "[GUIDANCE: outside_workspace] Write inside the project."
      );
    }
  });

  it("classifies every refusal family a call site hands over as blocked", () => {
    const refusals: PolicyRefusal[] = [
      refusal,
      buildSkillOffScopeDeliverableRefusal("demos/page.html"),
      buildHarnessOwnedPathRefusal(".mokun/x.json", ".mokun", "workspace_create"),
      buildOutsideWorkspaceRefusal("/tmp/other/a.md", "workspace_create", true),
      buildCreateTargetExistsRefusal("src/a.ts"),
      buildTabularReadRefusal("uploads/sales.csv"),
      refusalFromMode(buildWriteRecoveryMode("src/a.ts"))
    ];
    for (const entry of refusals) {
      const text = renderBlockedRefusal(entry);
      expect(text.startsWith(`[BLOCKED: ${entry.code}] `)).toBe(true);
      expect(entry.code).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(classifyToolResultOutcome(text)).toEqual({ status: "blocked" });
    }
  });
});

describe("steer note from typed data", () => {
  it("reads the refusal's steer text, never its body words", () => {
    const refusal: PolicyRefusal = {
      code: "demo_guard",
      body: "Blocked, refusing this call: the target is disabled.",
      steer: "read the file once, then edit it"
    };
    const note = renderSteerNote({ toolName: "workspace_read", steer: refusal.steer ?? "" });
    expect(note).toBe("[STEER] This call ran. From here: read the file once, then edit it.");
    const bare = renderSteerNote({
      toolName: "workspace_read",
      remedyDescription: "switch to workspace_search"
    });
    expect(bare).toBe("[STEER] This call ran. From here: switch to workspace_search.");
  });

  it("a mode-derived refusal carries the steer form of its body", () => {
    const refusal = refusalFromMode(buildWriteRecoveryMode("a.txt"));
    expect(refusal.steer).toBe(refusal.body);
  });
});

describe("call answered by the harness", () => {
  const refusal: PolicyRefusal = {
    code: "demo_cached",
    body: "Nothing changed since the last run.",
    answer: { fields: { path: "pages/a.html", passes: 2 } }
  };

  it("a block verdict writes a not_run outcome, a guidance verdict stays a guidance", () => {
    expect(renderBlockedRefusal(refusal)).toBe(
      '[TOOL OUTCOME] status=not_run code=demo_cached path="pages/a.html" passes=2\nNothing changed since the last run.'
    );
    expect(renderRefusalForVerdict("steer", refusal)).toBe(
      "[GUIDANCE: demo_cached] Nothing changed since the last run."
    );
  });

  it("result classification reads the not_run head as blocked", () => {
    expect(classifyToolResultOutcome(renderBlockedRefusal(refusal)).status).toBe("blocked");
  });
});
