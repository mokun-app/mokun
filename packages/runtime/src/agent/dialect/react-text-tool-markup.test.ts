import { describe, expect, it } from "vitest";

import {
  extractReactTextToolCalls,
  hasReactTextToolMarkup,
  stripReactTextToolMarkup
} from "./react-text-tool-markup.js";
import {
  hasXmlToolCallMarkup,
  stripXmlToolCallMarkup
} from "../presentation/formatters/xml-tool-markup.js";
import { StreamAccumulator } from "./stream-accumulator.js";

const leakedEnableGroup = [
  "[tools]",
  "---",
  "action: enable_tool_group",
  "action_input: {",
  '  "group": "web",',
  '  "reason": "To use web_search for the user\'s request."',
  "}",
  "---",
  "[/tools]"
].join("\n");

describe("react-text-tool-markup", () => {
  it("extracts enable_tool_group from a ReAct [tools] block", () => {
    const { calls, cleaned } = extractReactTextToolCalls(leakedEnableGroup);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.function.name).toBe("enable_tool_group");
    expect(JSON.parse(calls[0]?.function.arguments ?? "{}")).toEqual({
      group: "web",
      reason: "To use web_search for the user's request."
    });
    expect(cleaned).toBe("");
    expect(hasReactTextToolMarkup(leakedEnableGroup)).toBe(true);
  });

  it("keeps leading prose and strips the tool block", () => {
    const input = `I'll enable the image tools.\n\n${leakedEnableGroup}`;
    const { calls, cleaned } = extractReactTextToolCalls(input);
    expect(calls).toHaveLength(1);
    expect(cleaned).toBe("I'll enable the image tools.");
  });

  it("extracts workspace_ls from the same format", () => {
    const input = [
      "[tools]",
      "---",
      "action: workspace_ls",
      'action_input: {\n  "path": "uploads"\n}',
      "---",
      "[/tools]"
    ].join("\n");
    const { calls } = extractReactTextToolCalls(input);
    expect(calls[0]?.function.name).toBe("workspace_ls");
    expect(JSON.parse(calls[0]?.function.arguments ?? "{}")).toEqual({ path: "uploads" });
  });

  it("strips complete and incomplete blocks from visible text", () => {
    expect(stripReactTextToolMarkup(`Done.\n${leakedEnableGroup}`)).toBe("Done.");
    expect(stripReactTextToolMarkup("Before\n[tools]\n---\naction: workspace_ls")).toBe("Before");
  });

  it("is also stripped via the shared XML/tool-markup airlock", () => {
    expect(stripXmlToolCallMarkup(leakedEnableGroup)).toBe("");
    expect(hasXmlToolCallMarkup(leakedEnableGroup)).toBe(true);
  });

  it("StreamAccumulator promotes ReAct blocks like XML recovery", () => {
    const acc = new StreamAccumulator();
    acc.content = `Looking in uploads.\n\n${leakedEnableGroup}`;
    const calls = acc.extractReactTextToolCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.function.name).toBe("enable_tool_group");
    expect(acc.content).toBe("Looking in uploads.");
  });
});
