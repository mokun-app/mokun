import { describe, expect, it } from "vitest";
import {
  buildStreamWritePathRecoveryMode,
  evaluateStreamWritePath,
  evaluateStreamWritePaths,
  peekClosedPathFromPartialArgs,
  unescapeJsonString
} from "./stream-write-path-policy.js";
import type { SkillWorkspacePolicy } from "../../../skills/skill-workspace-policy.js";

const skillPolicy: SkillWorkspacePolicy = {
  suppressArtifactTools: true,
  deniedOutputs: ["html"],
  activeSkillRoots: ["/skills/demo-builder"],
  workspaceRoot: "/ws"
};

describe("stream-write-path-policy", () => {
  it("peeks a closed path from partial args before content arrives", () => {
    expect(peekClosedPathFromPartialArgs('{"path":"artifacts/x.html","content":')).toBe(
      "artifacts/x.html"
    );
    // Path string not closed yet — no peek.
    expect(peekClosedPathFromPartialArgs('{"path":"skill_output/_src_x.htm')).toBeUndefined();
    expect(peekClosedPathFromPartialArgs('{"path":"skill_output/_src_x.html","c')).toBe(
      "skill_output/_src_x.html"
    );
    expect(peekClosedPathFromPartialArgs('{"conte')).toBeUndefined();
  });

  it("unescapes JSON path strings", () => {
    expect(unescapeJsonString("skill_output\\\\_src.html")).toContain("skill_output");
    expect(peekClosedPathFromPartialArgs('{"path":"dir\\\\file.html"}')).toBe("dir\\file.html");
  });

  it("aborts artifact writes when a skill owns visual output", () => {
    const partial = '{"path":"artifacts/deck.html","content":"<!doctype';
    const verdict = evaluateStreamWritePath("workspace_create", partial, {
      skillWorkspacePolicy: skillPolicy
    });
    expect(verdict.action).toBe("abort");
    if (verdict.action === "abort") {
      expect(verdict.guardId).toBe("skill_artifact_scope");
      expect(verdict.message).toContain("BLOCKED");
      expect(verdict.message).toContain("skill_output");
      const mode = buildStreamWritePathRecoveryMode(verdict);
      expect(mode.kind).toBe("stream_retry");
      expect(mode.requiredNextAction).toBe("retry_deliverable_tool");
      expect(mode.summary).not.toContain("[SYSTEM");
    }
  });

  it("aborts writes into the installed skill package", () => {
    const partial = '{"path":"/skills/demo-builder/templates/starter.html","content":"x';
    const verdict = evaluateStreamWritePath("workspace_create", partial, {
      skillWorkspacePolicy: skillPolicy
    });
    expect(verdict.action).toBe("abort");
    if (verdict.action === "abort") {
      expect(verdict.guardId).toBe("skill_package_scope");
    }
  });

  it("continues for allowed skill_output paths and non-write tools", () => {
    expect(
      evaluateStreamWritePath(
        "workspace_create",
        '{"path":"skill_output/_src_deck.html","content":"',
        { skillWorkspacePolicy: skillPolicy }
      ).action
    ).toBe("continue");
    expect(
      evaluateStreamWritePath("read_skill_file", '{"path":"reference/blocks.md"}', {
        skillWorkspacePolicy: skillPolicy
      }).action
    ).toBe("continue");
    expect(
      evaluateStreamWritePath("workspace_create", '{"path":"artifacts/x.htm', {
        skillWorkspacePolicy: skillPolicy
      }).action
    ).toBe("continue"); // path string not closed yet
  });

  it("judges a skill file copy by its destination, not by the file it reads", () => {
    const into = (to: string) =>
      evaluateStreamWritePath(
        "read_skill_file",
        `{"skill":"design-website","path":"templates/a/example.html","to":"${to}"}`,
        { skillWorkspacePolicy: skillPolicy }
      );
    expect(into("marketing-saas/design-demos/dark-neon.html")).toMatchObject({
      action: "abort",
      guardId: "skill_deliverable_scope"
    });
    expect(into("skill_output/dark-neon.html").action).toBe("continue");
    // The destination has not streamed yet: nothing to judge.
    expect(
      evaluateStreamWritePath(
        "read_skill_file",
        '{"skill":"design-website","path":"templates/a/example.html","to":"market',
        { skillWorkspacePolicy: skillPolicy }
      ).action
    ).toBe("continue");
  });

  it("aborts new HTML outside skill_output (huashu-style ad-hoc folders)", () => {
    const partial = '{"path":"marketing-saas/design-demos/dark-neon.html","content":"<!DOCTYPE';
    const verdict = evaluateStreamWritePath("workspace_create", partial, {
      skillWorkspacePolicy: skillPolicy
    });
    expect(verdict.action).toBe("abort");
    if (verdict.action === "abort") {
      expect(verdict.guardId).toBe("skill_deliverable_scope");
      expect(verdict.message).toContain("skill_output/dark-neon.html");
      const mode = buildStreamWritePathRecoveryMode(verdict);
      expect(mode.kind).toBe("stream_retry");
      expect(mode.requiredNextAction).toBe("retry_deliverable_tool");
      expect(mode.summary).not.toContain("[SYSTEM");
    }
  });

  it("cuts an off-scope deliverable write and names the skill_output target", () => {
    const partial = '{"path":"decks/_src_change-management.html","content":"<!DOCTYPE';
    const verdict = evaluateStreamWritePath("workspace_create", partial, {
      skillWorkspacePolicy: skillPolicy
    });
    expect(verdict.action).toBe("abort");
    if (verdict.action === "abort") {
      expect(verdict.guardId).toBe("skill_deliverable_scope");
      expect(verdict.message).toContain("skill_output/_src_change-management.html");
      const recovery = buildStreamWritePathRecoveryMode(verdict);
      expect(recovery.forbiddenPatterns).toEqual(["retrying the same path"]);
    }
  });
});

describe("buildStreamWritePathRecoveryMode without a verdict", () => {
  it("still names the redirect contract generically", () => {
    const mode = buildStreamWritePathRecoveryMode();
    expect(mode.requiredNextAction).toBe("retry_deliverable_tool");
    expect(mode.subjectPaths).toBeUndefined();
    expect(mode.summary).not.toContain("[SYSTEM");
  });
});

describe("evaluateStreamWritePaths settling", () => {
  const ctx = { skillWorkspacePolicy: skillPolicy };
  const call = (args: string) => ({ function: { name: "workspace_create", arguments: args } });

  it("judges a call once its target is known and skips it on later chunks", () => {
    const settled = new Set<number>();
    const open = '{"content":"<p>';
    expect(evaluateStreamWritePaths([call(open)], ctx, settled).action).toBe("continue");
    expect(settled.size).toBe(0);

    const targeted = '{"path":"skill_output/_src_a.html","content":"<p>';
    expect(evaluateStreamWritePaths([call(targeted)], ctx, settled).action).toBe("continue");
    expect([...settled]).toEqual([0]);

    // A settled call is not read again, even when its arguments change shape.
    const poisoned = {
      function: {
        name: "workspace_create",
        get arguments(): string {
          throw new Error("settled call was rescanned");
        }
      }
    };
    expect(evaluateStreamWritePaths([poisoned], ctx, settled).action).toBe("continue");
  });

  it("matches the unsettled scan and still aborts a later forbidden call", () => {
    const settled = new Set<number>();
    const calls = [
      call('{"path":"skill_output/_src_a.html","content":"x"}'),
      call('{"path":"artifacts/deck.html","content":"<!doctype')
    ];
    const settledVerdict = evaluateStreamWritePaths(calls, ctx, settled);
    expect(settledVerdict).toEqual(evaluateStreamWritePaths(calls, ctx));
    expect(settledVerdict.action).toBe("abort");
    expect([...settled]).toEqual([0]);
  });
});
