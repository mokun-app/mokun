import { describe, expect, it } from "vitest";
import { resolveWriteCompletionStrategy } from "./write-completion-policy.js";
import {
  buildWriteCompletionRecoveryMode,
  writeCompletionDiscardReason
} from "./write-completion-recovery.js";
import {
  extractWritePathLenient,
  isExecutableWriteToolCall,
  resolveTruncatedWriteGate
} from "./truncated-write-gate.js";
import { buildCutToolCallRecovery } from "../tool-call/cut-tool-call-recovery.js";
import { buildCreateTargetExistsRefusal } from "./create-on-existing-policy.js";
import { renderBlockedRefusal } from "../../policy/steering-render.js";
import { renderRecoveryModeMessageWithEvidence } from "../../policy/steering-render.js";

describe("resolveWriteCompletionStrategy", () => {
  it("prefers create/append for a missing path", () => {
    const strategy = resolveWriteCompletionStrategy({
      path: "src/new.ts",
      pathExists: false,
      toolName: "workspace_create",
      reason: "truncated"
    });
    expect(strategy.kind).toBe("chunked_create_append");
    const mode = buildWriteCompletionRecoveryMode(strategy);
    expect(mode.suggestedTools).toContain("workspace_create");
    expect(mode.suggestedTools).toContain("workspace_append");
    expect(
      mode.forbiddenPatterns?.some((p) => /create on a path that already exists/i.test(p))
    ).toBe(false);
  });

  it("suggests read/replace and says the cut write did not run when the path already exists", () => {
    const strategy = resolveWriteCompletionStrategy({
      path: "package.json",
      pathExists: true,
      toolName: "workspace_replace",
      reason: "truncated"
    });
    expect(strategy.kind).toBe("read_then_replace");
    const mode = buildWriteCompletionRecoveryMode(strategy);
    expect(mode.suggestedTools).toContain("workspace_replace");
    expect(mode.suggestedTools).not.toContain("workspace_create");
    expect(mode.forbiddenPatterns).toContain("re-sending the whole file in one call");
    expect(mode.summary).toContain("did not run — the file is unchanged");
    expect(writeCompletionDiscardReason(strategy).text).toMatch(/read-then-replace/);
  });

  it("treats CREATE TARGET EXISTS as read_then_replace", () => {
    const strategy = resolveWriteCompletionStrategy({
      path: "package.json",
      reason: "create_exists",
      toolName: "workspace_create"
    });
    expect(strategy.kind).toBe("read_then_replace");
    expect(renderBlockedRefusal(buildCreateTargetExistsRefusal("package.json"))).toContain(
      "[BLOCKED: workspace_create_existing]"
    );
    expect(renderBlockedRefusal(buildCreateTargetExistsRefusal("package.json"))).toContain(
      "do not retry create"
    );
    expect(renderBlockedRefusal(buildCreateTargetExistsRefusal("package.json"))).toContain(
      "workspace_replace"
    );
  });

  it("routes data files to run_analysis when available", () => {
    const strategy = resolveWriteCompletionStrategy({
      path: "out.json",
      pathExists: false,
      hasDataAnalysisPath: true,
      reason: "truncated"
    });
    expect(strategy.kind).toBe("run_analysis");
    expect(buildWriteCompletionRecoveryMode(strategy).suggestedTools).toEqual(["run_analysis"]);
  });

  it("routes truncated artifact tools through artifact write RecoveryMode", () => {
    const strategy = resolveWriteCompletionStrategy({
      path: "artifacts/deck/overview.md",
      pathExists: false,
      usesArtifactTool: true,
      reason: "truncated"
    });
    expect(strategy.kind).toBe("artifact");
    const mode = buildWriteCompletionRecoveryMode(strategy);
    expect(mode.kind).toBe("write_recovery");
    expect(mode.suggestedTools).toContain("workspace_create");
    expect(mode.suggestedTools).toContain("workspace_append");
    expect(mode.forbiddenPatterns?.some((p) => /giant single-call write/i.test(p))).toBe(true);
    expect(mode.summary).not.toMatch(/\[SYSTEM:/);
  });

  it("infers exists=true for replace when pathExists is omitted", () => {
    expect(resolveWriteCompletionStrategy({ toolName: "workspace_replace" }).kind).toBe(
      "read_then_replace"
    );
  });

  it("routes a create on an existing path to read + replace, never chunked create→append", () => {
    const strategy = resolveWriteCompletionStrategy({
      path: "firma.html",
      pathExists: true,
      toolName: "workspace_create",
      reason: "create_exists"
    });
    expect(strategy.kind).toBe("read_then_replace");
    const mode = buildWriteCompletionRecoveryMode(strategy);
    expect(mode.suggestedTools).toEqual(["workspace_read", "workspace_replace"]);
    expect(mode.suggestedTools).not.toContain("workspace_append");
    expect(mode.summary).not.toMatch(/budget/i);
  });
});

describe("truncated write completion", () => {
  const truncatedCss = '{"path":"css/style.css","content":"body { color: red;';

  it("treats jsonrepair-closed truncated create args as executable", () => {
    expect(isExecutableWriteToolCall("workspace_create", truncatedCss)).toBe(true);
    expect(extractWritePathLenient(truncatedCss)).toBe("css/style.css");
  });

  it("executes a oneshot create whose content has unescaped quotes", () => {
    const raw = '{"path":"css/style.css","content":"body { font-family: "Inter", sans-serif; }"}';
    expect(isExecutableWriteToolCall("workspace_create", raw)).toBe(true);
    expect(extractWritePathLenient(raw)).toBe("css/style.css");
  });

  it("commits a truncated but parseable create instead of drop+retry", () => {
    const call = {
      id: "c1",
      type: "function" as const,
      function: {
        name: "workspace_create",
        arguments: JSON.stringify({ path: "css/style.css", content: "body{}" })
      }
    };
    const decision = resolveTruncatedWriteGate({
      validToolCalls: [call],
      rawToolCalls: [call],
      pathExists: () => false,
      sessionHasFile: () => false,
      usesArtifactTool: false,
      hasDataAnalysisPath: false
    });
    expect(decision.action).toBe("execute");
    if (decision.action === "execute") {
      expect(decision.toolCallsToKeep).toEqual([call]);
      expect(decision.steer).toBe(false);
    }
  });

  it("salvages truncated JSON from the raw accumulator and steers append", () => {
    const raw = {
      id: "c1",
      type: "function" as const,
      function: { name: "workspace_create", arguments: truncatedCss }
    };
    const decision = resolveTruncatedWriteGate({
      validToolCalls: [],
      rawToolCalls: [raw],
      pathExists: () => false,
      sessionHasFile: () => false,
      usesArtifactTool: false,
      hasDataAnalysisPath: false
    });
    expect(decision.action).toBe("execute");
    if (decision.action === "execute") {
      expect(decision.steer).toBe(true);
      expect(decision.toolCallsToKeep).toHaveLength(1);
      expect(decision.toolCallsToKeep[0]?.function.arguments).toContain("css/style.css");
      expect(JSON.parse(decision.toolCallsToKeep[0]!.function.arguments).content).toContain(
        "color: red"
      );
    }
  });

  it("retries only when the truncated write cannot execute", () => {
    const raw = {
      id: "c1",
      type: "function" as const,
      function: { name: "workspace_create", arguments: '{"path":"css/style.css","content":' }
    };
    const decision = resolveTruncatedWriteGate({
      validToolCalls: [],
      rawToolCalls: [raw],
      pathExists: () => false,
      sessionHasFile: () => false,
      usesArtifactTool: false,
      hasDataAnalysisPath: false
    });
    expect(decision.action).toBe("retry");
    if (decision.action === "retry") {
      expect(decision.strategy.path).toBe("css/style.css");
      expect(decision.strategy.kind).toBe("chunked_create_append");
    }
  });
});

describe("buildCutToolCallRecovery (a non-write call the output limit cut)", () => {
  const OFFICE_SCHEMA = {
    type: "object",
    properties: {
      mode: { type: "string", enum: ["create", "append", "patch"] },
      path: { type: "string" },
      blocks: { type: "array" }
    }
  };

  it("asks for parts through the offered append mode and says the server stopped early", () => {
    const { subject, mode, evidence } = buildCutToolCallRecovery({
      toolName: "create_document",
      parameters: OFFICE_SCHEMA,
      outputTokens: 907,
      outputLimit: 32_768
    });
    expect(subject).toBe("create_document");
    expect(mode.kind).toBe("stream_retry");
    expect(mode.summary).toBe(
      "Your `create_document` call was cut off before its arguments were complete, so it did not run and nothing changed. " +
        'Send it in parts: `create_document` with the first part of the content now, then `create_document` with mode "append" ' +
        "and the `path` its result returns for the rest, a few items per call."
    );
    expect(mode.exitCondition).toContain('the rest with mode "append"');
    expect(mode.suggestedTools).toEqual(["create_document"]);
    expect(mode.forbiddenPatterns).toEqual([
      "the whole deliverable in one call",
      "repeating the same text inside an argument"
    ]);
    expect(evidence).toBe(
      'The cut `create_document` call did not run: the server ended the output inside it after 907 of 32,768 allowed tokens (finish_reason "length").'
    );
  });

  it("names no append mode the schema does not offer, and the limit when the output reached it", () => {
    const { mode, evidence } = buildCutToolCallRecovery({
      toolName: "create_spreadsheet",
      parameters: { type: "object", properties: { title: { type: "string" } } },
      outputTokens: 32_768,
      outputLimit: 32_768
    });
    expect(mode.summary).not.toContain("append");
    expect(mode.summary).toContain("again with arguments short enough to finish in one response");
    expect(mode.forbiddenPatterns).toEqual(["the same oversized arguments again"]);
    expect(evidence).toBe(
      "The cut `create_spreadsheet` call did not run: the output reached the 32,768-token limit inside it."
    );
  });

  it("budgets per target path, and suggests no tool that was not offered", () => {
    const recovery = buildCutToolCallRecovery({ toolName: "mystery_tool", path: " out/a.docx " });
    expect(recovery.subject).toBe("out/a.docx");
    expect(recovery.mode.subjectPaths).toEqual(["out/a.docx"]);
    expect(recovery.mode.suggestedTools).toBeUndefined();
    expect(recovery.evidence).toBe(
      'The cut `mystery_tool` call did not run: the output stopped inside it (finish_reason "length").'
    );
  });

  it("keeps the facts in the minimal steering render (capable / hosted models)", () => {
    const { mode, evidence } = buildCutToolCallRecovery({
      toolName: "create_document",
      parameters: OFFICE_SCHEMA,
      outputTokens: 907,
      outputLimit: 32_768
    });
    const minimal = renderRecoveryModeMessageWithEvidence(mode, evidence, "minimal");
    expect(minimal).toContain("Exit condition: `create_document` runs with complete arguments");
    expect(minimal).toContain('the rest with mode "append"');
    expect(minimal).toContain("Evidence: The cut `create_document` call did not run");
    const verbose = renderRecoveryModeMessageWithEvidence(mode, evidence, "verbose");
    expect(verbose).toContain("so it did not run and nothing changed");
  });

  it("a server runaway cut names the server's reason, not a full budget", () => {
    const { mode, evidence } = buildCutToolCallRecovery({
      toolName: "create_document",
      parameters: OFFICE_SCHEMA,
      outputTokens: 907,
      outputLimit: 32_768,
      runaway: "tool call repeated a 64-token window 8 times"
    });
    expect(evidence).toBe(
      "The cut `create_document` call did not run: the server stopped it (tool call repeated a 64-token window 8 times)."
    );
    expect(mode.summary).toContain("Call `create_document` again with complete arguments");
    expect(mode.summary).toContain("If the content really is that long, send it in parts");
    expect(mode.summary).not.toContain("allowed tokens");
    expect(mode.forbiddenPatterns).toEqual(["repeating the same text inside an argument"]);

    const plain = buildCutToolCallRecovery({
      toolName: "web_search",
      runaway: "tool call exceeded 262,144 bytes"
    });
    expect(plain.mode.summary).not.toContain("parts");
    expect(plain.mode.exitCondition).toBe("`web_search` runs with complete arguments");
  });
});

describe("cut write recovery offers the parts only after the failure", () => {
  const cutHtml = '{"path":"skill_output/page.html","content":"<section><div class=\\"stat';
  const call = (args: string) => ({
    id: "w1",
    type: "function" as const,
    function: { name: "workspace_create", arguments: args }
  });

  it("continues a saved prefix instead of asking for a rewrite", () => {
    const decision = resolveTruncatedWriteGate({
      validToolCalls: [],
      rawToolCalls: [call(cutHtml)],
      pathExists: () => false,
      sessionHasFile: () => false,
      usesArtifactTool: false,
      hasDataAnalysisPath: false
    });
    expect(decision.action).toBe("execute");
    if (decision.action !== "execute") return;
    expect(decision.steer).toBe(true);
    expect(decision.strategy.prefixSaved).toBe(true);
    const mode = buildWriteCompletionRecoveryMode(decision.strategy);
    expect(mode.summary).toMatch(/part that arrived is saved/);
    expect(mode.suggestedTools).toEqual(["workspace_append"]);
  });

  it("holds back a cut create over an existing file and retries as read-then-replace", () => {
    const decision = resolveTruncatedWriteGate({
      validToolCalls: [],
      rawToolCalls: [call(cutHtml)],
      pathExists: (relative) => relative === "skill_output/page.html",
      sessionHasFile: () => false,
      usesArtifactTool: false,
      hasDataAnalysisPath: false
    });
    expect(decision.action).toBe("retry");
    if (decision.action !== "retry") return;
    expect(decision.strategy.kind).toBe("read_then_replace");
    const mode = buildWriteCompletionRecoveryMode(decision.strategy);
    expect(mode.summary).toContain("did not run — the file is unchanged");
    expect(mode.suggestedTools).toContain("workspace_read");
  });

  it("holds back a cut create over a file this session wrote", () => {
    const decision = resolveTruncatedWriteGate({
      validToolCalls: [],
      rawToolCalls: [call(cutHtml)],
      pathExists: () => false,
      sessionHasFile: (relative) => relative === "skill_output/page.html",
      usesArtifactTool: false,
      hasDataAnalysisPath: false
    });
    expect(decision.action).toBe("retry");
  });

  it("holds back a cut replace, whose half new_string would take the matched text's place", () => {
    const cutReplace = {
      id: "r1",
      type: "function" as const,
      function: {
        name: "workspace_replace",
        arguments: '{"path":"notes.md","old_string":"## Plan","new_string":"## Plan\n- first'
      }
    };
    const decision = resolveTruncatedWriteGate({
      validToolCalls: [],
      rawToolCalls: [cutReplace],
      pathExists: () => true,
      sessionHasFile: () => false,
      usesArtifactTool: false,
      hasDataAnalysisPath: false
    });
    expect(decision.action).toBe("retry");
  });

  it("runs the complete calls of a batch and steers on the held-back cut create", () => {
    const complete = {
      id: "w0",
      type: "function" as const,
      function: {
        name: "workspace_create",
        arguments: JSON.stringify({ path: "notes.md", content: "# Notes\n" })
      }
    };
    const decision = resolveTruncatedWriteGate({
      validToolCalls: [complete],
      rawToolCalls: [complete, call(cutHtml)],
      pathExists: (relative) => relative === "skill_output/page.html",
      sessionHasFile: () => false,
      usesArtifactTool: false,
      hasDataAnalysisPath: false
    });
    expect(decision.action).toBe("execute");
    if (decision.action !== "execute") return;
    expect(decision.toolCallsToKeep).toEqual([complete]);
    expect(decision.steer).toBe(true);
    expect(decision.strategy.path).toBe("skill_output/page.html");
    expect(decision.strategy.prefixSaved).toBeUndefined();
  });

  it("continues a cut append on an existing file with append", () => {
    const cutAppend = {
      id: "a1",
      type: "function" as const,
      function: { name: "workspace_append", arguments: '{"path":"notes.md","content":"- second' }
    };
    const decision = resolveTruncatedWriteGate({
      validToolCalls: [],
      rawToolCalls: [cutAppend],
      pathExists: () => true,
      sessionHasFile: () => false,
      usesArtifactTool: false,
      hasDataAnalysisPath: false
    });
    expect(decision.action).toBe("execute");
    if (decision.action !== "execute") return;
    expect(decision.strategy.prefixSaved).toBe(true);
    const mode = buildWriteCompletionRecoveryMode(decision.strategy);
    expect(mode.suggestedTools).toEqual(["workspace_append"]);
  });

  it("offers create-then-append when nothing could be written", () => {
    const strategy = resolveWriteCompletionStrategy({
      reason: "truncated",
      path: "notes.md",
      toolName: "workspace_create",
      pathExists: false
    });
    const mode = buildWriteCompletionRecoveryMode(strategy);
    expect(mode.summary).toMatch(/easier way now/i);
    expect(mode.summary).not.toMatch(/part that arrived is saved/);
  });
});
