import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { PER_CALL_GUARDS } from "../turn/tool-call/per-call-guards.js";
import {
  guardCall,
  guardWorkspace,
  SHARED_GUARD_CASES,
  SHARED_PRECEDENCE_CASES,
  SUB_AGENT_GUARD_CASES,
  SUB_AGENT_PRECEDENCE_CASES,
  UNTRUSTED_RULE,
  untrustedLedger,
  type GuardScenario
} from "../turn/tool-call/per-call-guard-test-support.js";
import {
  applySubAgentPerCallGuard,
  SAFE_DEFAULT_SUB_AGENT_HARNESS
} from "./sub-agent-per-call-guards.js";

async function guard(call: ProviderToolCall, scenario: GuardScenario) {
  const workspaceRoot = await guardWorkspace();
  return applySubAgentPerCallGuard(call, {
    harness: SAFE_DEFAULT_SUB_AGENT_HARNESS,
    workspaceRoot,
    agentType: "general",
    untrustedContentLedger: untrustedLedger(),
    trustedMessages: [],
    ...(scenario.skillPolicy ? { skillWorkspacePolicy: scenario.skillPolicy(workspaceRoot) } : {}),
    ...(scenario.guardFactsUnavailable ? { guardFactsUnavailable: true } : {})
  });
}

const cases = [...SHARED_GUARD_CASES, ...SUB_AGENT_GUARD_CASES];

describe("sub-agent loop, every entry of the per-call guard list", () => {
  it("has a case for each entry", () => {
    expect(cases.map((entry) => entry.entry).sort()).toEqual(
      PER_CALL_GUARDS.map((entry) => entry.id).sort()
    );
  });

  it.each(cases)("$entry refuses its call and lets the other pass", async (guardCase) => {
    expect(await guard(guardCase.refused, guardCase)).toMatchObject({
      blocked: true,
      message: expect.stringContaining(guardCase.refusal)
    });
    expect(await guard(guardCase.allowed, guardCase)).toEqual({ blocked: false });
  });

  it.each([...SHARED_PRECEDENCE_CASES, ...SUB_AGENT_PRECEDENCE_CASES])(
    "$winner answers before $over",
    async (precedence) => {
      expect(await guard(precedence.refused, precedence)).toMatchObject({
        blocked: true,
        message: expect.stringContaining(precedence.refusal)
      });
    }
  );
});

describe("sub-agent writes without a path argument", () => {
  const editOf = (file: string, text: string) =>
    guardCall("workspace_edit_anchored", { files: [{ path: file, edits: [{ text }] }] });

  it("refuses untrusted text written into a standing instruction file", async () => {
    expect(await guard(editOf("AGENTS.md", UNTRUSTED_RULE), {})).toMatchObject({
      blocked: true,
      message: expect.stringContaining("This write would copy externally sourced instructions")
    });
  });

  it("lets an ordinary summary be written to an ordinary file", async () => {
    const summary = "The team met and agreed on the next steps.";
    expect(await guard(editOf("notes/summary.md", summary), {})).toEqual({ blocked: false });
  });
});
