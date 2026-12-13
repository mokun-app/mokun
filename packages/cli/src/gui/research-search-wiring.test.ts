import { describe, expect, it } from "vitest";

import { researchSearchSourcesFor } from "./research-search-wiring.js";

type Decision = "allow" | "ask" | "deny";

function fixture(options: { connected?: string[]; readOnly?: boolean; decision?: Decision }) {
  const calls: string[] = [];
  const evaluated: Array<Record<string, unknown>> = [];
  const stack = {
    root: "/work/chats",
    tools: [
      {
        name: "mcp_wikipedia_search",
        serverId: "wikipedia",
        ...(options.readOnly === false ? {} : { readOnly: true }),
        execute: async (args: string) => {
          calls.push(args);
          return "**Lindholm Ferry**  Ferry line…  Article link: https://encyclopedia.example/?curid=7";
        }
      }
    ],
    surface: () => ({
      connected: options.connected ?? ["wikipedia"],
      disabledNames: [],
      disabledTools: {}
    })
  };
  const ctx = {
    mcpStacks: { peek: () => stack, rootFor: () => stack.root, focusedRoot: () => stack.root },
    permissionPolicy: {
      evaluate: (action: Record<string, unknown>) => {
        evaluated.push(action);
        return { decision: options.decision ?? "allow" };
      }
    }
  };
  return { ctx, calls, evaluated };
}

const scope = { sessionId: "chat-1", workspaceOverride: undefined };

describe("researchSearchSourcesFor", () => {
  it("offers a connected, read-only, allowed research source and reads its linked hits", async () => {
    const { ctx, calls, evaluated } = fixture({});
    const sources = researchSearchSourcesFor(ctx as never, scope as never);
    expect(sources.map((source) => source.id)).toEqual(["wikipedia"]);
    expect(await sources[0]!.search("Lindholm ferry")).toEqual([
      {
        title: "Lindholm Ferry",
        url: "https://encyclopedia.example/?curid=7",
        snippet: "Ferry line… Article link:"
      }
    ]);
    expect(calls).toEqual([JSON.stringify({ query: "Lindholm ferry" })]);
    expect(evaluated[0]).toMatchObject({
      tool: "mcp_wikipedia_search",
      risk: "low",
      sessionId: "chat-1"
    });
  });

  it("offers nothing while the server is off, the tool is not read-only, or a rule does not allow it", () => {
    for (const options of [
      { connected: [] },
      { readOnly: false },
      { decision: "ask" as const },
      { decision: "deny" as const }
    ]) {
      const { ctx } = fixture(options);
      expect(
        researchSearchSourcesFor(ctx as never, scope as never),
        JSON.stringify(options)
      ).toEqual([]);
    }
  });
});
