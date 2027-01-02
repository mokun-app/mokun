import { beforeEach, describe, expect, it, vi } from "vitest";

import { appendShellEffects } from "../../../tools/shell/shell-effects.js";
import {
  evaluateSkillBuildRecoveryState,
  extractShellResultExitCode
} from "../../../skills/skill-build-recovery.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { applyQaEvidenceAndShellEffects } from "./tool-call-post-effects-qa-evidence.js";
import { recordVerificationEvidence } from "../../evidence/verification-evidence.js";

vi.mock("../../qa-gate.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../qa-gate.js")>();
  return {
    ...actual,
    markQaToolsFromResults: vi.fn()
  };
});

vi.mock("../../evidence/verification-evidence.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../evidence/verification-evidence.js")>();
  return {
    ...actual,
    recordVerificationEvidence: vi.fn(async () => [])
  };
});

vi.mock("../../project-map/index.js", () => ({
  markPathsAfterWrites: vi.fn(async () => undefined)
}));

vi.mock("../../../skills/skill-build-recovery.js", () => ({
  evaluateSkillBuildRecoveryState: vi.fn(() => ({ blockingOpen: false, scriptKey: "" })),
  extractShellResultExitCode: vi.fn((): number | null => 0),
  shellResultOutputText: () => ""
}));

function shellResultWithEffects(touched: string[], deleted: string[] = []): string {
  return `${appendShellEffects("ok", { touched, deleted })}\n`;
}

describe("applyQaEvidenceAndShellEffects shell mutation notch (L10)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("notches the loop guard when shell effects report touched files", async () => {
    const loopCtx = new LoopTurnContext();
    const notchWorkspaceMutation = vi.fn();
    const ctx = {
      loopCtx,
      workspaceRoot: "/tmp",
      regularCalls: [
        {
          id: "1",
          type: "function",
          function: {
            name: "shell_exec",
            arguments: JSON.stringify({ command: "cat > src/a.ts <<'EOF'\nfixed\nEOF" })
          }
        }
      ],
      results: [
        {
          id: "1",
          name: "shell_exec",
          content: shellResultWithEffects(["src/a.ts"])
        }
      ],
      sink: {
        addSystemMessage: () => undefined
      },
      loopGuard: { notchWorkspaceMutation }
    } as unknown as PostEffectContext;

    await applyQaEvidenceAndShellEffects(ctx);

    expect(notchWorkspaceMutation).toHaveBeenCalledOnce();
    expect(loopCtx.files.filesModifiedThisSession.get("src/a.ts")).toBe("shell_exec");
  });

  it("books shell-touched files before the batch's verification evidence reads the ledger", async () => {
    const loopCtx = new LoopTurnContext();
    let subjectsAtRecord: string[] = [];
    vi.mocked(recordVerificationEvidence).mockImplementationOnce(async (input) => {
      subjectsAtRecord = [...input.subjects];
      return [];
    });
    const ctx = {
      loopCtx,
      workspaceRoot: "/tmp",
      regularCalls: [
        {
          id: "1",
          type: "function",
          function: { name: "shell_exec", arguments: JSON.stringify({ command: "make gen" }) }
        },
        {
          id: "2",
          type: "function",
          function: { name: "workspace_verify_project", arguments: "{}" }
        }
      ],
      results: [
        { id: "1", name: "shell_exec", content: shellResultWithEffects(["src/gen.ts"]) },
        { id: "2", name: "workspace_verify_project", content: '{"success":false}' }
      ],
      sink: { addSystemMessage: () => undefined }
    } as unknown as PostEffectContext;

    await applyQaEvidenceAndShellEffects(ctx);

    expect(subjectsAtRecord).toEqual(["src/gen.ts"]);
  });

  it("does not hand the run the files a branch switch brought", async () => {
    const loopCtx = new LoopTurnContext();
    const epoch = loopCtx.files.writeEpoch();
    const notchWorkspaceMutation = vi.fn();
    const ctx = {
      loopCtx,
      workspaceRoot: "/tmp",
      regularCalls: [
        {
          id: "1",
          type: "function",
          function: {
            name: "shell_exec",
            arguments: JSON.stringify({ command: "git checkout ferries" })
          }
        }
      ],
      results: [
        {
          id: "1",
          name: "shell_exec",
          content: appendShellEffects("Switched to branch 'ferries'", {
            touched: [],
            deleted: [],
            broughtByGit: ["src/ferry.ts"]
          })
        }
      ],
      sink: { addSystemMessage: () => undefined },
      loopGuard: { notchWorkspaceMutation }
    } as unknown as PostEffectContext;

    await applyQaEvidenceAndShellEffects(ctx);

    expect(loopCtx.files.filesModifiedThisSession.size).toBe(0);
    expect(loopCtx.files.writeEpoch()).not.toBe(epoch);
    expect(notchWorkspaceMutation).toHaveBeenCalledOnce();
  });

  it("does not notch when the shell touched nothing", async () => {
    const loopCtx = new LoopTurnContext();
    const notchWorkspaceMutation = vi.fn();
    const ctx = {
      loopCtx,
      workspaceRoot: "/tmp",
      regularCalls: [
        {
          id: "1",
          type: "function",
          function: {
            name: "shell_exec",
            arguments: JSON.stringify({ command: "npm test" })
          }
        }
      ],
      results: [
        {
          id: "1",
          name: "shell_exec",
          content: shellResultWithEffects([])
        }
      ],
      sink: {
        addSystemMessage: () => undefined
      },
      loopGuard: { notchWorkspaceMutation }
    } as unknown as PostEffectContext;

    await applyQaEvidenceAndShellEffects(ctx);

    expect(notchWorkspaceMutation).not.toHaveBeenCalled();
  });

  it("marks harness-verified progress on a passing integration check and drops write_known_path recovery", async () => {
    const loopCtx = new LoopTurnContext();
    expect(
      loopCtx.armRecoveryMode({
        kind: "explore_exhausted",
        summary: "observing without writing",
        requiredNextAction: "write_known_path",
        exitCondition: "a workspace file is changed"
      }).outcome
    ).toBe("armed");
    const retireRunControl = vi.fn();
    const ctx = {
      loopCtx,
      workspaceRoot: "/tmp",
      regularCalls: [
        {
          id: "1",
          type: "function",
          function: {
            name: "workspace_integration_check",
            arguments: "{}"
          }
        }
      ],
      results: [
        {
          id: "1",
          name: "workspace_integration_check",
          content: JSON.stringify({ success: true, summary: "wired" })
        }
      ],
      sink: {
        addSystemMessage: () => undefined,
        retireRunControl
      },
      loopGuard: { notchWorkspaceMutation: vi.fn() }
    } as unknown as PostEffectContext;

    await applyQaEvidenceAndShellEffects(ctx);

    expect(loopCtx.verify.harnessVerifiedProgress).toBe(true);
    expect(loopCtx.activeRecoveryMode).toBeNull();
    expect(retireRunControl).toHaveBeenCalledWith("recovery-mode");
  });

  it("carries the skill's own report as typed evidence, not as a prose head", async () => {
    vi.mocked(evaluateSkillBuildRecoveryState).mockReturnValueOnce({
      blockingOpen: true,
      scriptKey: "scripts/build.py",
      summary: "BLOCKING:\n  - slide 3 overflows"
    });
    const addStructuredControl = vi.fn();
    const ctx = {
      loopCtx: new LoopTurnContext(),
      workspaceRoot: "/tmp",
      regularCalls: [
        {
          id: "1",
          type: "function",
          function: {
            name: "shell_exec",
            arguments: JSON.stringify({ command: "python3 scripts/build.py" })
          }
        }
      ],
      results: [{ id: "1", name: "shell_exec", content: "build failed" }],
      sink: { addSystemMessage: () => undefined, addStructuredControl },
      loopGuard: { notchWorkspaceMutation: vi.fn() }
    } as unknown as PostEffectContext;

    await applyQaEvidenceAndShellEffects(ctx);

    const [key, state] = addStructuredControl.mock.calls[0]!;
    expect(key).toBe("skill-build-recovery");
    expect(state.kind).toBe("advisory");
    expect(state.family).toBe("verification_follow_up");
    expect(state.summary).not.toContain("[");
    expect(state.evidenceScope).toContain("slide 3 overflows");
  });

  it("retires the skill-build recovery control when the opening script reruns clean", async () => {
    vi.mocked(evaluateSkillBuildRecoveryState).mockReturnValueOnce({
      blockingOpen: false,
      cleared: true,
      scriptKey: "scripts/build.py"
    });
    const loopCtx = new LoopTurnContext();
    loopCtx.qaGateState.skillBuildRecoveryOpen = true;
    loopCtx.qaGateState.skillBuildRecoveryScript = "scripts/build.py";
    const retireRunControl = vi.fn();
    const ctx = {
      loopCtx,
      workspaceRoot: "/tmp",
      regularCalls: [
        {
          id: "1",
          type: "function",
          function: {
            name: "shell_exec",
            arguments: JSON.stringify({ command: "python3 scripts/build.py" })
          }
        }
      ],
      results: [
        {
          id: "1",
          name: "shell_exec",
          content: "build complete"
        }
      ],
      sink: {
        addSystemMessage: () => undefined,
        retireRunControl
      },
      loopGuard: { notchWorkspaceMutation: vi.fn() }
    } as unknown as PostEffectContext;

    await applyQaEvidenceAndShellEffects(ctx);

    expect(loopCtx.qaGateState.skillBuildRecoveryOpen).toBe(false);
    expect(retireRunControl).toHaveBeenCalledWith("skill-build-recovery");
  });

  it("keeps the skill-build obligation when an unrelated command succeeds", async () => {
    vi.mocked(evaluateSkillBuildRecoveryState).mockReturnValueOnce({
      blockingOpen: false,
      cleared: true,
      scriptKey: "ls skill_output"
    });
    const loopCtx = new LoopTurnContext();
    loopCtx.qaGateState.skillBuildRecoveryOpen = true;
    loopCtx.qaGateState.skillBuildRecoveryScript = "scripts/build.py";
    const retireRunControl = vi.fn();
    const ctx = {
      loopCtx,
      workspaceRoot: "/tmp",
      regularCalls: [
        {
          id: "1",
          type: "function",
          function: {
            name: "shell_exec",
            arguments: JSON.stringify({ command: "ls skill_output" })
          }
        }
      ],
      results: [{ id: "1", name: "shell_exec", content: "deck.html" }],
      sink: {
        addSystemMessage: () => undefined,
        retireRunControl
      },
      loopGuard: { notchWorkspaceMutation: vi.fn() }
    } as unknown as PostEffectContext;

    await applyQaEvidenceAndShellEffects(ctx);

    expect(loopCtx.qaGateState.skillBuildRecoveryOpen).toBe(true);
    expect(retireRunControl).not.toHaveBeenCalledWith("skill-build-recovery");
  });

  it("passes no exit code for a call without an observed one, so a background start clears nothing", async () => {
    vi.mocked(extractShellResultExitCode).mockReturnValue(null);
    const loopCtx = new LoopTurnContext();
    const ctx = {
      loopCtx,
      workspaceRoot: "/tmp",
      regularCalls: [
        {
          id: "1",
          type: "function",
          function: {
            name: "shell_start",
            arguments: JSON.stringify({ command: "python3 scripts/build.py" })
          }
        }
      ],
      results: [{ id: "1", name: "shell_start", content: '{"success":true,"exit_code":null}' }],
      sink: { addSystemMessage: () => undefined },
      loopGuard: { notchWorkspaceMutation: vi.fn() }
    } as unknown as PostEffectContext;

    await applyQaEvidenceAndShellEffects(ctx);
    vi.mocked(extractShellResultExitCode).mockReturnValue(0);

    expect(evaluateSkillBuildRecoveryState).toHaveBeenCalledWith(
      "python3 scripts/build.py",
      null,
      expect.anything()
    );
  });

  it("records structured shell failure catalogs in the evidence ledger", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.files.filesModifiedThisSession.set("src/app.ts", "workspace_replace");
    const ctx = {
      loopCtx,
      workspaceRoot: "/tmp",
      traceSubmitId: "submit-1",
      regularCalls: [
        {
          id: "1",
          type: "function",
          function: { name: "shell_exec", arguments: JSON.stringify({ command: "go test ./..." }) }
        }
      ],
      results: [
        {
          id: "1",
          name: "shell_exec",
          content: "Error: command exited with code 1",
          structuredEvidence: { failingTests: ["TestWidget", "TestParser"] }
        }
      ],
      sink: {
        addSystemMessage: () => undefined
      },
      loopGuard: { notchWorkspaceMutation: vi.fn() }
    } as unknown as PostEffectContext;

    await applyQaEvidenceAndShellEffects(ctx);

    const record = loopCtx.evidenceLedger
      .all()
      .find((item) => item.checkId === "shell_test_failure_catalog");
    expect(record?.outcome).toBe("fail");
    expect(record?.summary).toContain('"TestWidget"');
    expect(record?.failingTests).toEqual(["TestWidget", "TestParser"]);
  });
});
