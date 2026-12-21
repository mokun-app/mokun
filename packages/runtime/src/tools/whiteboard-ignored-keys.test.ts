import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";

import { executeBuiltinTool } from "./definitions/builtin-tool-executor.js";
import { webFetchPageFromContent } from "./web-fetch-result.js";
import { normalizeWhiteboardSpec } from "./whiteboard-spec.js";

const boxes = ["1", "2", "3"].map((id, index) => ({
  id,
  shape: "roundRect",
  text: `Step ${id}`,
  color: "blue",
  x: 200,
  y: 40 + index * 120,
  width: 220,
  height: 70
}));

describe("unused spec keys are never silent", () => {
  it("reads arrows kept under another key as connectors and says so", () => {
    const { spec, dropped } = normalizeWhiteboardSpec({
      title: "Hiring flow",
      elements: boxes,
      connections: [
        { from: "1", to: "2", label: "" },
        { from: "2", to: "3", label: "Yes" }
      ]
    });
    expect(spec.connectors).toHaveLength(2);
    expect(spec.connectors?.[1]?.labels?.[0]?.text).toBe("Yes");
    expect(dropped).toEqual([
      "whiteboard.connections: 2 arrows read as connectors — arrows go in whiteboard.connectors as {from, to, label}"
    ]);
  });

  it("reads a stringified arrow list under another key too", () => {
    const { spec } = normalizeWhiteboardSpec({
      elements: boxes,
      edges: JSON.stringify([{ from: "1", to: "3" }])
    });
    expect(spec.connectors).toHaveLength(1);
  });

  it("reports a key the spec does not use, with what it reads", () => {
    const { spec, dropped } = normalizeWhiteboardSpec({
      elements: boxes,
      links: [{ source: "1", target: "2" }],
      legend: "blue = steps"
    });
    expect(spec.connectors).toBeUndefined();
    expect(dropped).toHaveLength(2);
    expect(dropped[0]).toMatch(
      /^whiteboard\.links \(1 items\) ignored — not on the board\. The spec reads title, board, tweaks, frames, elements, connectors/
    );
    expect(dropped[0]).toContain("whiteboard.connectors as {from, to, label}");
    expect(dropped[1]).toMatch(/^whiteboard\.legend ignored/);
  });

  it("names connector keys the reader does not use", () => {
    const { dropped } = normalizeWhiteboardSpec({
      elements: boxes,
      connectors: [
        { from: "1", to: "2", arrowhead: "open" },
        { from: "2", to: "3", arrowhead: "open" }
      ]
    });
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toMatch(
      /^connectors 1, 2: arrowhead ignored — a connector reads id, from, to/
    );
  });

  it("stays quiet when every key is read", () => {
    const { dropped } = normalizeWhiteboardSpec({
      title: "Quiet",
      background: "#F7F8FA",
      elements: boxes,
      connectors: [{ from: "1", to: "2", label: "Go", style: "dashed" }]
    });
    expect(dropped).toEqual([]);
  });
});

describe("create_whiteboard_artifact with arrows under `connections`", () => {
  it("saves the arrows and tells the model where they belong", async () => {
    const workspaceRoot = await makeTempDir("mokun-whiteboard-keys-");
    const result = await executeBuiltinTool(
      {
        workspaceRoot,
        webSearch: {
          search: async () => "",
          fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
        }
      },
      {
        id: "call_flow",
        type: "function",
        function: {
          name: "create_whiteboard_artifact",
          arguments: JSON.stringify({
            ops: [{ op: "update_board", color: "#F7F8FA", title: "Hiring flow" }],
            whiteboard: {
              elements: boxes,
              connections: [
                { from: "1", label: "", to: "2" },
                { from: "2", label: "Yes", to: "3" }
              ]
            }
          })
        }
      }
    );
    const parsed = JSON.parse(String(result)) as {
      success: boolean;
      dropped?: string[];
      board: unknown;
    };
    expect(parsed.success).toBe(true);
    expect(parsed.dropped).toEqual([
      "whiteboard.connections: 2 arrows read as connectors — arrows go in whiteboard.connectors as {from, to, label}"
    ]);
    expect(JSON.stringify(parsed.board)).toContain("connector");
  });
});
