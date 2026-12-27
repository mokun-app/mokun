import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../provider/openai-compatible-gateway.js";
import { buildContextBreakdown, scaleContextBreakdown } from "./context-breakdown.js";
import {
  CONTEXT_ITEM_KEYS,
  CONTEXT_ITEM_KEY_PREFIXES,
  CONTEXT_PART_KINDS
} from "../contracts/context-breakdown.js";
import { buildSystemPrompt } from "./prompts/system-prompts.js";
import { wrapSkillBody } from "../skills/skill-history.js";
import { CONTEXT_BRIDGE_HEADER } from "./turn/history/history-manager-types.js";
import { estimatePromptTokens } from "./turn/provider-limits/provider-payload-policy.js";
import { prepareControlInjection } from "../utils/control-injection.js";

function tool(name: string, description: string): ProviderToolDefinition {
  return {
    type: "function",
    function: { name, description, parameters: { type: "object", properties: {} } }
  };
}

const systemPrompt = `${buildSystemPrompt({
  workspaceSummary: "Workspace: /home/demo/orchard-planner",
  cavemanLevel: "off",
  omitWorkspaceSuffix: true
})}\n\n# Project instructions\nUse tabs. Run the planner tests before you finish.`;

const memoryNotice =
  "## Project Knowledge (from persistent memory)\n- the planner keeps seeds in plots.json";
const epochNotice =
  "Calendar date updated — use this as the current date going forward:\n2031-04-02";

function conversation(): ProviderMessage[] {
  return [
    { role: "system", content: systemPrompt },
    { role: "system", content: memoryNotice },
    { role: "system", content: epochNotice },
    { role: "system", content: wrapSkillBody("seed-sorter", "Sort seeds by sowing month.") },
    { role: "system", content: "[context-budget] Context is filling up." },
    { role: "user", content: prepareControlInjection("[WORKSPACE WRITE LEDGER] saved plots.json") },
    {
      role: "user",
      content: [
        { type: "text", text: "Why does the plot grid overflow on narrow screens?" },
        { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }
      ]
    },
    {
      role: "assistant",
      content: "Let me look at the grid.",
      reasoning_content: "The grid probably uses a fixed column count.",
      tool_calls: [
        {
          id: "c1",
          type: "function",
          function: { name: "read_file", arguments: '{"path":"grid.css"}' }
        },
        { id: "c2", type: "function", function: { name: "shell", arguments: '{"cmd":"ls"}' } }
      ]
    },
    {
      role: "tool",
      tool_call_id: "c1",
      content: ".grid { grid-template-columns: repeat(6, 1fr); }"
    },
    { role: "tool", tool_call_id: "c2", content: "grid.css\nplots.json" },
    {
      role: "system",
      content: `${CONTEXT_BRIDGE_HEADER}Earlier: the user asked about seed sorting.`
    }
  ];
}

const origins: Record<string, "memory" | "session_context"> = {
  [memoryNotice]: "memory",
  [epochNotice]: "session_context"
};

describe("buildContextBreakdown", () => {
  const specs = [
    tool("read_file", "Read a file from the workspace."),
    tool("shell", "Run a shell command."),
    tool("mcp_tracker_list_issues", "List issues in the tracker.")
  ];
  const breakdown = buildContextBreakdown({
    messages: conversation(),
    toolSpecs: specs,
    compactAtTokens: 52_428.4,
    noticeOrigin: (content) => origins[content]
  });
  const part = (kind: string) => breakdown.parts.find((p) => p.kind === kind);
  const item = (kind: string, key: string) => part(kind)?.items.find((i) => i.key === key);

  it("puts every message and tool schema into exactly one line", () => {
    const counted = estimatePromptTokens(conversation(), specs);
    // Per-spec counting and the split of the system prompt round a little differently.
    expect(Math.abs(breakdown.totalTokens - counted) / counted).toBeLessThan(0.05);
    expect(breakdown.parts.map((p) => p.kind)).toEqual([
      "system",
      "tools",
      "context",
      "conversation",
      "toolResults",
      "attachments"
    ]);
    for (const p of breakdown.parts) {
      expect(p.tokens).toBe(p.items.reduce((sum, i) => sum + i.tokens, 0));
    }
    expect(breakdown.compactAtTokens).toBe(52_428);
  });

  it("splits Mokun's own prompt from the project part of the system prompt", () => {
    expect(item("system", "rules")!.tokens).toBeGreaterThan(item("system", "project")!.tokens);
    expect(item("system", "project")!.tokens).toBeGreaterThan(0);
  });

  it("groups tool schemas by MCP server and counts them", () => {
    expect(item("tools", "builtin")?.count).toBe(2);
    expect(item("tools", "mcp:tracker")?.count).toBe(1);
  });

  it("files notices by the origin their writer gave, else as harness notices", () => {
    expect(item("context", "memory")!.tokens).toBeGreaterThan(0);
    expect(item("context", "sessionContext")!.tokens).toBeGreaterThan(0);
    expect(item("context", "skills")?.count).toBe(1);
    expect(item("context", "notices")!.tokens).toBeGreaterThan(0);
    expect(item("conversation", "summary")!.tokens).toBeGreaterThan(0);
  });

  it("separates the reply, its tool calls and its reasoning", () => {
    expect(item("conversation", "reasoning")!.tokens).toBeGreaterThan(0);
    expect(item("conversation", "toolCalls")?.count).toBe(2);
    expect(item("conversation", "assistant")!.tokens).toBeGreaterThan(0);
    // The write ledger is served in the user role but is the harness's notice, not the user's.
    expect(item("conversation", "user")?.count).toBe(1);
  });

  it("names tool results after the call they answer and charges images flat", () => {
    expect(item("toolResults", "tool:read_file")?.count).toBe(1);
    expect(item("toolResults", "tool:shell")?.count).toBe(1);
    expect(item("attachments", "images")).toEqual({ key: "images", tokens: 1500, count: 1 });
  });

  it("folds tool results past the named ones into one line", () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    const messages: ProviderMessage[] = [
      {
        role: "assistant",
        content: "",
        tool_calls: names.map((name, i) => ({
          id: `t${i}`,
          type: "function" as const,
          function: { name, arguments: "{}" }
        }))
      },
      ...names.map((_, i) => ({
        role: "tool" as const,
        tool_call_id: `t${i}`,
        content: "result ".repeat(10 * (names.length - i))
      }))
    ];
    const folded = buildContextBreakdown({ messages, toolSpecs: [], compactAtTokens: 0 });
    const results = folded.parts.find((p) => p.kind === "toolResults")!.items;
    expect(results.map((i) => i.key)).toEqual([
      "tool:a",
      "tool:b",
      "tool:c",
      "tool:d",
      "otherTools"
    ]);
    expect(results.at(-1)?.count).toBe(2);
  });
});

describe("scaleContextBreakdown", () => {
  const breakdown = buildContextBreakdown({
    messages: conversation(),
    toolSpecs: [tool("read_file", "Read a file.")],
    compactAtTokens: 1000
  });

  it("maps the parts onto the reported prompt size", () => {
    const scaled = scaleContextBreakdown(breakdown, breakdown.totalTokens * 2)!;
    expect(Math.abs(scaled.totalTokens - breakdown.totalTokens * 2)).toBeLessThanOrEqual(
      breakdown.parts.reduce((n, p) => n + p.items.length, 0)
    );
    for (const p of scaled.parts) {
      expect(p.tokens).toBe(p.items.reduce((sum, i) => sum + i.tokens, 0));
    }
    expect(scaled.compactAtTokens).toBe(1000);
  });

  it("leaves the breakdown alone when a size is unknown", () => {
    expect(scaleContextBreakdown(breakdown, 0)).toBe(breakdown);
    expect(scaleContextBreakdown(undefined, 500)).toBeUndefined();
  });
});

describe("contracts/context-breakdown.json", () => {
  const contract = JSON.parse(
    readFileSync(
      path.resolve(import.meta.dirname, "../../../../contracts/context-breakdown.json"),
      "utf8"
    )
  ) as { kinds: string[]; itemKeys: string[]; itemKeyPrefixes: string[] };

  it("holds the sets the types declare", () => {
    expect(contract.kinds).toEqual([...CONTEXT_PART_KINDS]);
    expect(contract.itemKeys).toEqual([...CONTEXT_ITEM_KEYS]);
    expect(contract.itemKeyPrefixes).toEqual([...CONTEXT_ITEM_KEY_PREFIXES]);
  });

  it("names every kind and key the builder produces, and lists none it cannot", () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    const extra: ProviderMessage[] = [
      {
        role: "assistant",
        content: "",
        tool_calls: names.map((name) => ({
          id: `x-${name}`,
          type: "function",
          function: { name: `probe_${name}`, arguments: "{}" }
        }))
      },
      ...names.map((name) => ({
        role: "tool" as const,
        tool_call_id: `x-${name}`,
        content: "ok"
      }))
    ];
    const built = buildContextBreakdown({
      messages: [...conversation(), ...extra],
      toolSpecs: [tool("read_file", "Read."), tool("mcp_tracker_list_issues", "List.")],
      compactAtTokens: 1,
      noticeOrigin: (content) => origins[content]
    });
    expect(built.parts.map((p) => p.kind)).toEqual(contract.kinds);
    const keys = built.parts.flatMap((p) => p.items.map((i) => i.key as string));
    const prefixOf = (key: string) => contract.itemKeyPrefixes.find((p) => key.startsWith(p));
    expect([...new Set(keys.filter((k) => !prefixOf(k)))].sort()).toEqual(
      [...contract.itemKeys].sort()
    );
    expect([...new Set(keys.map(prefixOf).filter(Boolean))].sort()).toEqual(
      [...contract.itemKeyPrefixes].sort()
    );
  });
});
