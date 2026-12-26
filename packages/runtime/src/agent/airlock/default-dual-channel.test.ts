import { describe, expect, it } from "vitest";

import { deriveDefaultDualChannel, deriveDisplayActions } from "./default-dual-channel.js";
import { attachDualChannelTrailer } from "./dual-channel.js";
import { formatToon } from "../presentation/formatters/toon-formatters.js";
import { finalizeToolCallThroughAirlock } from "./tool-airlock.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";

function prepared(name: string, args: Record<string, unknown> = {}) {
  const toolCall: ProviderToolCall = {
    id: "tc_1",
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  };
  return {
    toolCall,
    args,
    requestedArgs: args,
    input: { rawArguments: toolCall.function.arguments, validationErrors: [], normalizations: [] },
    semanticNormalizations: [] as string[]
  };
}

describe("default dual-channel (F1-1)", () => {
  it("derives displaySummary for tools without a trailer", () => {
    const channel = deriveDefaultDualChannel({
      toolName: "workspace_pwd",
      body: "/Users/me/proj\n"
    });
    expect(channel.displaySummary?.trim().length).toBeGreaterThan(0);
    expect(channel.displaySummary).not.toContain("<!--mokun-channel");
  });

  it("keeps explicit trailer summary over the default", () => {
    const channel = deriveDefaultDualChannel({
      toolName: "web_fetch",
      body: JSON.stringify({ success: true, path: "artifacts/page.html", url: "https://ex.test" }),
      existing: { displaySummary: "**Custom** fetch summary" }
    });
    expect(channel.displaySummary).toBe("**Custom** fetch summary");
  });

  it("derives web_search actions from TOON result tables", () => {
    const body = formatToon([
      { title: "First, page", url: "https://a.example/x", snippet: "s" },
      { title: "Second", url: "https://b.example/y", snippet: "t" }
    ]);
    expect(deriveDisplayActions("web_search", body)).toEqual([
      "First, page — https://a.example/x",
      "Second — https://b.example/y"
    ]);
  });

  it("adds path/url actions for web_fetch and artifacts", () => {
    expect(
      deriveDisplayActions(
        "web_fetch",
        JSON.stringify({ success: true, path: "artifacts/a.html", url: "https://ex.test/a" })
      )
    ).toEqual(expect.arrayContaining(["Path: artifacts/a.html", "URL: https://ex.test/a"]));

    expect(
      deriveDisplayActions(
        "create_artifact",
        JSON.stringify({ success: true, path: "artifacts/dash.html", title: "Compare" })
      )
    ).toEqual(expect.arrayContaining(["Path: artifacts/dash.html", "Title: Compare"]));
  });

  it("derives path actions from a files[] batch envelope (T4)", () => {
    expect(
      deriveDisplayActions(
        "workspace_replace",
        JSON.stringify({
          success: true,
          files: [{ path: "js/main.js" }, { path: "index.html" }]
        })
      )
    ).toEqual(expect.arrayContaining(["Path: js/main.js", "Path: index.html"]));
  });

  it("derives structured failing-test evidence for shell results", () => {
    const channel = deriveDefaultDualChannel({
      toolName: "shell_exec",
      args: { command: "cargo test" },
      body: "---- parser::tests::rejects_bad stdout ----\nthread panicked"
    });
    expect(channel.structuredEvidence?.failingTests).toEqual(["parser::tests::rejects_bad"]);
  });

  it("finalize always surfaces displaySummary without putting it in modelContent", () => {
    const longBody = `${"hit line\n".repeat(40)}done`;
    const finalized = finalizeToolCallThroughAirlock(prepared("workspace_ls"), longBody, {
      rendering: "compact",
      deliverToModel: true
    });
    expect(finalized.displaySummary?.length).toBeGreaterThan(0);
    expect(finalized.displaySummary!.length).toBeLessThan(longBody.length);
    expect(finalized.modelContent).toContain("hit line");
    expect(finalized.modelContent).not.toContain("<!--mokun-channel");
    expect(finalized.rawContent).toBe(longBody);
  });

  it("derives the summary's phrase beside it, and none for a body that is all data", () => {
    const listing = deriveDefaultDualChannel({
      toolName: "workspace_glob",
      body: "docs/a.md\ndocs/b.md"
    });
    expect(listing.displaySummary).toBe("2 matches");
    expect(listing.displayPhrase).toEqual({ key: "result.matches", args: { count: 2 } });
    const data = deriveDefaultDualChannel({ toolName: "garden_lookup", body: "Compost is ready." });
    expect(data.displaySummary).toBe("Compost is ready.");
    expect(data.displayPhrase).toBeUndefined();
  });

  it("explicit trailer still wins after finalize", () => {
    const body = attachDualChannelTrailer("a.ts:1:foo\nb.ts:2:bar", {
      displaySummary: '**Search** 2 hits for "foo"',
      displayActions: ["a.ts:1:foo", "b.ts:2:bar"]
    });
    const finalized = finalizeToolCallThroughAirlock(
      prepared("workspace_search", { query: "foo" }),
      body,
      { rendering: "compact", deliverToModel: false }
    );
    expect(finalized.displaySummary).toBe('**Search** 2 hits for "foo"');
    expect(finalized.displayActions).toEqual(["a.ts:1:foo", "b.ts:2:bar"]);
    expect(finalized.modelContent).toBe("a.ts:1:foo\nb.ts:2:bar");
  });

  it("derives deep_research source and finding actions from prose output", () => {
    const body = [
      "Deep research complete: 2 round(s), 2 sources read.",
      "Confidence: high (0.82) — breadth; recency.",
      "",
      "Sources:",
      "[S1] Toucan | San Diego Zoo — https://animals.sandiegozoo.org/animals/toucan",
      "[S2] Keel-billed Toucan — https://www.pbs.org/…",
      "",
      "Key findings per source (trimmed to a fair share each):",
      "Toucans are frugivores with oversized bills used for thermoregulation.",
      "They nest in tree hollows across Central and South America.",
      "",
      "Full accumulated findings: .mokun/research/notes.md"
    ].join("\n");
    const actions = deriveDisplayActions("deep_research", body);
    expect(actions[0]).toMatch(/2 sources read/);
    expect(actions.some((line) => line.includes("sandiegozoo.org"))).toBe(true);
    expect(actions.some((line) => line.includes("frugivores"))).toBe(true);
  });

  it("takes one finding line per deep_research source block, never the block label", () => {
    const body = [
      "Deep research complete: 1 round(s), 2 sources read.",
      "",
      "Sources:",
      "[S1] Toucan — https://zoo.example/toucan",
      "[S2] Bills — https://bird.example/bills",
      "",
      "Key findings per source (trimmed to a fair share each):",
      "### S1 · zoo.example",
      "Toucans are frugivores.",
      "They nest in tree hollows.",
      "",
      "### S2 · bird.example",
      "Bills regulate body heat.",
      "",
      "Full accumulated findings: .mokun/research/notes.md"
    ].join("\n");
    const actions = deriveDisplayActions("deep_research", body);
    expect(actions).toContain("Toucans are frugivores.");
    expect(actions).toContain("Bills regulate body heat.");
    expect(actions).not.toContain("They nest in tree hollows.");
    expect(actions.some((line) => line.startsWith("###"))).toBe(false);
  });
});
