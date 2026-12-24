import { describe, expect, it } from "vitest";

import { AgentEventEmitter } from "../../events.js";
import { wrapSkillBody } from "../../../skills/skill-history.js";
import { HistoryManager } from "./history-manager.js";

function makeRecordingGateway() {
  const requests: Array<Record<string, any>> = [];
  return {
    requests,
    async *streamChatCompletion(request: Record<string, any>) {
      requests.push(request);
      yield {
        choices: [{ index: 0, delta: { content: "## Goal\n- keep going" }, finish_reason: null }]
      };
      yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
    }
  };
}

function makeHistory(gateway: unknown): HistoryManager {
  const history = new HistoryManager(
    "test",
    new AgentEventEmitter(),
    gateway as any,
    async (role) => ({ role, modelId: "test-model", source: "default" as const }),
    1
  );
  history.setHistory(
    Array.from({ length: 34 }, (_, index) => ({
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `turn ${index} ${"x".repeat(200)}`
    }))
  );
  return history;
}

function bridgeTurn(tail: Array<{ role: "system"; content: string }> = []) {
  return {
    systemPrompt: "LIVE SYSTEM PROMPT",
    tools: [],
    enableThinking: false,
    readRunControlTail: () => tail,
    contextCeilingTokens: 131_072
  };
}

describe("history compaction", () => {
  it("keeps a message appended while the PreCompact hook runs", async () => {
    const history = makeHistory(makeRecordingGateway());
    history.preCompactHookSource = async () => {
      history.addMessage({ role: "system", content: "[HOOK-TIME NOTICE] appended mid-hook" });
    };

    const result = await history.maybeCompactHistory("main", 1, {
      estimatedTokens: 70_000,
      bridgeTurn: bridgeTurn() as any
    });

    expect(result.compacted).toBe(true);
    const contents = history.getHistory().map((m) => String(m.content));
    expect(contents).toContain("[HOOK-TIME NOTICE] appended mid-hook");
  });

  it("seeds the bridge with the live workplan from the facts owner, not a stale anchor block", async () => {
    const gateway = makeRecordingGateway();
    const history = makeHistory(gateway);
    history.compactionFactsSource = async () => ({
      changedFiles: [],
      evidenceLines: [],
      workplanExcerpt: "[WORKPLAN — HOST NORMALIZED]\nSteps:\n- `parse` Write the parser [done]",
      workplanSteps: [{ id: "parse", title: "Write the parser", status: "done" }]
    });

    await history.maybeCompactHistory("main", 1, {
      estimatedTokens: 70_000,
      bridgeTurn: bridgeTurn([
        {
          role: "system",
          content: "[WORKPLAN — HOST NORMALIZED]\nSteps:\n- `parse` Write the parser [pending]"
        }
      ]) as any
    });

    const brief = String(gateway.requests[0]!.messages.at(-1)?.content);
    expect(brief).toContain("### Done\n- `parse` Write the parser");
    expect(brief).not.toMatch(/## Next Steps\n- `parse`/);
  });
});

describe("active brief across a bridge", () => {
  it("keeps the only user turn verbatim behind the bridge when the keep window is all tool loop", async () => {
    const gateway = makeRecordingGateway();
    const history = makeHistory(gateway);
    const brief = { role: "user" as const, content: "Write the term paper as a docx." };
    history.setHistory([
      brief,
      ...Array.from({ length: 40 }, (_, index) => ({
        role: "assistant" as const,
        content: `step ${index} ${"x".repeat(200)}`
      }))
    ]);

    const result = await history.maybeCompactHistory("main", 1, {
      estimatedTokens: 70_000,
      bridgeTurn: bridgeTurn() as any
    });

    expect(result.compacted).toBe(true);
    const messages = history.getHistory();
    expect(String(messages[0]?.content)).toContain("INTERMEDIATE CONTEXT BRIDGE");
    expect(messages[1]).toEqual(brief);
    expect(messages.filter((message) => message.role === "user")).toEqual([brief]);
  });
});

describe("provider prompt-token floor after compaction", () => {
  function makeRoleHistory(gateway: unknown): HistoryManager {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      gateway as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1,
      undefined,
      undefined,
      // Production wires a role gateway resolver — the compaction host must
      // still write through to the manager, not to a snapshot copy.
      () => gateway as any
    );
    history.setHistory(
      Array.from({ length: 34 }, (_, index) => ({
        role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
        content: `turn ${index} ${"x".repeat(200)}`
      }))
    );
    return history;
  }

  it("clears the pre-compaction floor even when the append-turn bridge is rejected", async () => {
    const rejecting = {
      // eslint-disable-next-line require-yield
      async *streamChatCompletion() {
        throw new Error("400 request exceeds the available context size");
      }
    };
    const history = makeRoleHistory(rejecting);
    history.noteProviderPromptTokens(149_931);
    const before = history.getHistoryLength();

    const result = await history.maybeCompactHistory("main", 1, {
      estimatedTokens: 153_743,
      bridgeTurn: bridgeTurn() as any
    });

    expect(result.compacted).toBe(true);
    expect(history.getHistoryLength()).toBeLessThan(before);
    expect(history.getLastProviderPromptTokens()).toBeUndefined();
    expect(history.resolveCompactionPressureTokens(57_555)).toBe(57_555);
  });

  it("clears the floor after a retention-only compaction with a role gateway", async () => {
    const history = makeRoleHistory(makeRecordingGateway());
    history.setHistory(
      Array.from({ length: 30 }, (_, index) => ({
        role: index === 0 ? ("user" as const) : ("tool" as const),
        content: `tool ${index} ${"x".repeat(200)}`,
        ...(index === 0 ? {} : { tool_call_id: `c${index}` })
      })) as any
    );
    history.noteProviderPromptTokens(149_931);
    history.retainRecentMessagesForPayload("overflow", 6, { minMessages: 4 });
    expect(history.getLastProviderPromptTokens()).toBeUndefined();
  });
});

describe("skill bodies across a bridge", () => {
  const body = wrapSkillBody("kiln-glazing", "## SKILL: Kiln Glazing\nDip twice, fire at cone 6.");
  const loadedEarly = () => [
    { role: "user" as const, content: "Glaze the bowls with the kiln skill." },
    {
      role: "assistant" as const,
      content: "",
      tool_calls: [
        {
          id: "call-load",
          type: "function" as const,
          function: { name: "load_skill", arguments: '{"skill_id":"kiln-glazing"}' }
        }
      ]
    },
    { role: "tool" as const, tool_call_id: "call-load", content: `Loaded.\n\n${body}` },
    ...Array.from({ length: 40 }, (_, index) => ({
      role: "assistant" as const,
      content: `step ${index} ${"x".repeat(200)}`
    }))
  ];

  async function compactWith(activeIds: string[]): Promise<string[]> {
    const history = makeHistory(makeRecordingGateway());
    history.setHistory(loadedEarly());
    history.activeSkillIdsSource = () => new Set(activeIds);
    const result = await history.maybeCompactHistory("main", 1, {
      estimatedTokens: 70_000,
      bridgeTurn: bridgeTurn() as any
    });
    expect(result.compacted).toBe(true);
    return history.getHistory().map((m) => `${m.role}: ${String(m.content)}`);
  }

  it("re-seats an active skill's body right behind the bridge and the brief", async () => {
    const messages = await compactWith(["kiln-glazing"]);
    expect(messages[0]).toContain("INTERMEDIATE CONTEXT BRIDGE");
    expect(messages[1]).toContain("Glaze the bowls");
    expect(messages[2]).toBe(`system: ${body}`);
    expect(messages.filter((m) => m.includes("[skill body: kiln-glazing]"))).toHaveLength(1);
  });

  it("does not carry a skill that was deactivated", async () => {
    const messages = await compactWith([]);
    expect(messages.some((m) => m.includes("skill body"))).toBe(false);
  });
});

describe("addSkillBodyOnce", () => {
  const body = wrapSkillBody("loom:weave", "## SKILL: Loom\nCount the warp threads first.");

  it("writes a body once per skill and never rewrites an earlier message", () => {
    const history = makeHistory(makeRecordingGateway());
    const before = history.getHistory();

    expect(history.addSkillBodyOnce(body)).toBe(true);
    expect(history.addSkillBodyOnce(body)).toBe(false);
    expect(history.addSkillBodyOnce("[skill body: loom:weave]\nnewer\n[/skill body]")).toBe(false);

    const after = history.getHistory();
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.slice(before.length)).toEqual([{ role: "system", content: body }]);
  });

  it("writes a body again once a reducer left none behind", () => {
    const history = makeHistory(makeRecordingGateway());
    history.addSkillBodyOnce(body);
    history.setHistory(
      history.getHistory().filter((m) => !String(m.content).includes("skill body"))
    );
    expect(history.addSkillBodyOnce(body)).toBe(true);
  });
});
