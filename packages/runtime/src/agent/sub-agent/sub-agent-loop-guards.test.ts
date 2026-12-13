import { describe, expect, it } from "vitest";
import {
  buildEmptyResponseNudge,
  buildMalformedToolJsonNudge,
  buildNarratedImplementationNudge,
  buildTurnBudgetSpentNudge,
  dropCutToolCall,
  isSubAgentActingCall
} from "./sub-agent-loop-guards.js";

const call = (name: string, args: Record<string, unknown> = {}) => ({
  function: { name, arguments: JSON.stringify(args) }
});

describe("sub-agent loop nudges speak the RecoveryMode voice", () => {
  const nudges = [
    ["malformed tool JSON", buildMalformedToolJsonNudge("workspace_create")],
    ["narrated implementation", buildNarratedImplementationNudge()],
    ["empty response", buildEmptyResponseNudge()],
    ["turn budget spent", buildTurnBudgetSpentNudge(50)]
  ] as const;

  it.each(nudges)(
    "%s is a system message with a recovery contract, not [SYSTEM:] prose",
    (_, msg) => {
      expect(msg.role).toBe("system");
      const content = String(msg.content);
      expect(content).toContain("RECOVERY MODE");
      expect(content).not.toContain("[SYSTEM:");
    }
  );

  it("names the failed tool and the write tools the contract expects", () => {
    expect(String(buildMalformedToolJsonNudge("workspace_create").content)).toContain(
      "workspace_create"
    );
    expect(String(buildNarratedImplementationNudge().content)).toContain("workspace_append");
  });
});

describe("isSubAgentActingCall (TOOL_EFFECTS per call, not by name)", () => {
  it("sees selector-dependent mutations of read-by-default frontdoors", () => {
    expect(
      isSubAgentActingCall(call("web_fetch", { url: "https://x.test", mode: "collect" }))
    ).toBe(true);
  });

  it("keeps the read-only forms of the same tools read-only", () => {
    expect(isSubAgentActingCall(call("git", { action: "status" }))).toBe(false);
    expect(isSubAgentActingCall(call("web_fetch", { url: "https://x.test" }))).toBe(false);
    expect(isSubAgentActingCall(call("workspace_read", { path: "a.ts" }))).toBe(false);
  });

  it("counts writes, shell runs and shell task control as acting", () => {
    expect(isSubAgentActingCall(call("workspace_create", { path: "a.ts", content: "x" }))).toBe(
      true
    );
    expect(isSubAgentActingCall(call("shell_exec", { command: "npm test" }))).toBe(true);
    expect(isSubAgentActingCall(call("shell_task", { action: "wait", id: "t1" }))).toBe(true);
  });
});

describe("dropCutToolCall", () => {
  const cutWrite = {
    id: "w1",
    type: "function" as const,
    function: { name: "workspace_create", arguments: '{"path":"a.html","content":"<tr>' }
  };
  const done = {
    id: "r1",
    type: "function" as const,
    function: { name: "workspace_read", arguments: '{"path":"b.ts"}' }
  };

  it("leaves a write the output limit cut to the truncated-write gate", () => {
    const result = dropCutToolCall(
      { cutToolCall: () => cutWrite },
      [done, cutWrite],
      undefined,
      undefined
    );
    expect(result.toolCalls).toEqual([done, cutWrite]);
    expect(result.notice).toBeUndefined();
  });

  it("drops a write a server runaway cut and names the server's reason", () => {
    const result = dropCutToolCall(
      {
        cutToolCall: () => cutWrite,
        serverRunaway: "tool call repeated a 64-token window 8 times"
      },
      [done, cutWrite],
      undefined,
      undefined
    );
    expect(result.toolCalls).toEqual([done]);
    expect(String(result.notice?.content)).toContain(
      "the server stopped it (tool call repeated a 64-token window 8 times)"
    );
  });
});
