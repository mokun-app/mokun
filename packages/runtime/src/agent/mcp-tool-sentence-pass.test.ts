import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { McpToolFacts } from "../mcp/mcp-tool-ownership.js";
import type { ProviderGateway } from "../provider/provider-types.js";
import { runMcpToolSentencePass, toolsWantingSentences } from "./mcp-tool-sentence-pass.js";
import { McpToolSentenceStore } from "./presentation/mcp-tool-sentence-store.js";
import {
  fillMcpToolSentences,
  mcpToolSentenceBrief,
  mcpToolSentenceKey,
  parseMcpToolSentenceReply,
  validSentence
} from "./presentation/mcp-tool-sentences.js";

const RUN_SCRIPT: McpToolFacts = {
  serverId: "garden",
  readOnly: false,
  destructive: false,
  openWorld: undefined,
  title: "Run script",
  description: "Runs a script in the open garden planner session.",
  inputSchema: {
    type: "object",
    properties: {
      code: { type: "string", description: "Script source" },
      bed: { type: "string", title: "Bed name" },
      notify: { type: "boolean" }
    },
    required: ["code", "bed", "notify"]
  }
};
const TOOLS = [{ name: "mcp_garden_run_script", facts: RUN_SCRIPT }];

function replyingGateway(content: string, finishReason = "stop") {
  const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
  const gateway = {
    createChatCompletion: async (request: (typeof requests)[number]) => {
      requests.push(request);
      return {
        id: "r1",
        model: "local",
        choices: [
          { index: 0, message: { role: "assistant", content }, finish_reason: finishReason }
        ]
      };
    }
  } as unknown as ProviderGateway;
  return { gateway, requests };
}

async function freshStore(): Promise<McpToolSentenceStore> {
  return new McpToolSentenceStore(
    path.join(await makeTempDir("mcp-sentences-"), "mcp-tool-sentences.json")
  );
}

describe("MCP tool sentence templates", () => {
  it("lets a sentence name only short required scalar fields", () => {
    const fields = ["code", "bed"];
    expect(validSentence("Runs a script on bed {bed}.", fields)).toBe(
      "Runs a script on bed {bed}."
    );
    expect(validSentence("Sets {notify}.", fields)).toBeUndefined();
    expect(validSentence("See https://example.com for {bed}.", fields)).toBeUndefined();
    expect(validSentence("Runs {bed} {", fields)).toBeUndefined();
    expect(validSentence(42, fields)).toBeUndefined();
  });

  it("briefs the model with what the tool declares and never a call's values", () => {
    const brief = mcpToolSentenceBrief(TOOLS);
    const [entry] = JSON.parse(brief.user) as Array<{ fields: Array<{ name: string }> }>;
    expect(entry?.fields.map((field) => field.name)).toEqual(["code", "bed"]);
    expect(brief.user).toContain("open garden planner");
    expect(brief.system).toContain("zh-Hans");
  });

  it("keeps each language's valid sentence and drops the rest", () => {
    const reply = JSON.stringify({
      mcp_garden_run_script: {
        en: "Runs a script for bed {bed} in your garden planner.",
        de: "Führt ein Skript für Beet {bed} in deinem Gartenplaner aus.",
        fr: "Exécute {unknown}."
      },
      mcp_other_tool: { en: "Not asked for." }
    });
    const learned = parseMcpToolSentenceReply(`Sure:\n${reply}`, TOOLS);
    expect([...learned.keys()]).toEqual(["mcp_garden_run_script"]);
    expect(learned.get("mcp_garden_run_script")).toEqual({
      en: "Runs a script for bed {bed} in your garden planner.",
      de: "Führt ein Skript für Beet {bed} in deinem Gartenplaner aus."
    });
  });

  it("fills the call's values in and drops a language whose field the call left empty", () => {
    const sentences = { en: "Runs a script for bed {bed}.", de: "Führt ein Skript aus." };
    expect(fillMcpToolSentences(sentences, { bed: "Herbs‮ north" })).toEqual({
      en: "Runs a script for bed Herbs north.",
      de: "Führt ein Skript aus."
    });
    expect(fillMcpToolSentences(sentences, {})).toEqual({ de: "Führt ein Skript aus." });
    const long = { en: "Writes {bed}.", de: "Schreibt {bed}." };
    const filled = fillMcpToolSentences(long, {
      bed: "/Users/alice/garden/plans/two-thousand-twenty-seven/north-bed/herbs.txt"
    });
    expect(filled?.en).toMatch(/^Writes …[^ ]*\/herbs\.txt\.$/);
    expect(
      fillMcpToolSentences(long, { bed: "the long north bed by the fence where the basil grows" })
        ?.en
    ).toMatch(/^Writes the long north bed .*…\.$/);
  });
});

describe("MCP tool sentence pass", () => {
  it("asks once per tool, isolated, and keeps the sentences for later dialogs", async () => {
    const store = await freshStore();
    const key = mcpToolSentenceKey(TOOLS[0]!.name, RUN_SCRIPT);
    const { gateway, requests } = replyingGateway(
      JSON.stringify({ mcp_garden_run_script: { en: "Runs a script for bed {bed}." } })
    );
    const wanted = toolsWantingSentences(
      ["mcp_garden_run_script", "shell_exec"],
      () => RUN_SCRIPT,
      store
    );
    expect(wanted.map((tool) => tool.name)).toEqual(["mcp_garden_run_script"]);

    const learned = await runMcpToolSentencePass({
      tools: wanted,
      serving: { gateway, modelId: "local" },
      store,
      signal: new AbortController().signal
    });

    expect(learned).toBe(1);
    expect(requests[0]?.messages.map((message) => message.role)).toEqual(["system", "user"]);
    expect(store.get(key)).toEqual({ en: "Runs a script for bed {bed}." });
    expect(toolsWantingSentences(["mcp_garden_run_script"], () => RUN_SCRIPT, store)).toEqual([]);
  });

  it("gives up on a tool after its attempts and skips read-only tools", async () => {
    const store = await freshStore();
    const { gateway } = replyingGateway("no JSON here");
    for (let round = 0; round < 2; round += 1) {
      await runMcpToolSentencePass({
        tools: TOOLS,
        serving: { gateway, modelId: "local" },
        store,
        signal: new AbortController().signal
      });
    }
    expect(toolsWantingSentences(["mcp_garden_run_script"], () => RUN_SCRIPT, store)).toEqual([]);
    expect(
      toolsWantingSentences(
        ["mcp_garden_list_beds"],
        () => ({ ...RUN_SCRIPT, readOnly: true }),
        await freshStore()
      )
    ).toEqual([]);
  });

  it("asks again when the tool's declaration changed", async () => {
    const store = await freshStore();
    store.record(mcpToolSentenceKey(TOOLS[0]!.name, RUN_SCRIPT), { en: "Runs a script." });
    const changed = { ...RUN_SCRIPT, description: "Runs a script and saves the plan." };
    expect(
      toolsWantingSentences(["mcp_garden_run_script"], () => changed, store).map(
        (tool) => tool.name
      )
    ).toEqual(["mcp_garden_run_script"]);
  });
});
