import { describe, expect, it } from "vitest";

import { renderWhiteboardHtml } from "./whiteboard-render.js";
import { strokePathD } from "./whiteboard-render-elements.js";
import type { WhiteboardSpec } from "./whiteboard-spec.js";

const baseSpec: WhiteboardSpec = {
  schemaVersion: 2,
  title: "Nordlicht Festival",
  board: { color: "#f5f2ea" },
  tweaks: [],
  frames: [
    {
      id: "poster",
      name: "Poster",
      box: { x: 40, y: 40, width: 600, height: 400 },
      tweakIds: [],
      elements: [
        {
          id: "t1",
          kind: "text",
          box: { x: 20, y: 20, width: 300, height: 60 },
          content: {
            text: "NORDLICHT",
            marks: [{ start: 0, end: 9, mark: "bold" }]
          },
          fontSize: 40,
          color: "#101828"
        },
        {
          id: "sh1",
          kind: "shape",
          shape: "ellipse",
          box: { x: 320, y: 20, width: 120, height: 80 },
          fill: "#00a3a1",
          stroke: "#101828",
          strokeWidth: 2
        },
        {
          id: "st1",
          kind: "stroke",
          points: [
            { x: 0, y: 0 },
            { x: 10.25, y: 5 },
            { x: 20, y: 12 }
          ],
          color: "#e0501a",
          width: 2
        }
      ]
    }
  ]
};

describe("renderWhiteboardHtml", () => {
  it("positions frames and elements from box", () => {
    const { html } = renderWhiteboardHtml(baseSpec);
    expect(html).toContain('data-mokun-frame="poster"');
    expect(html).toContain("left:40px;top:40px;width:600px;height:400px");
    expect(html).toContain('data-mokun-id="t1"');
    expect(html).toContain("font-size:40px");
  });

  it("renders one <path> per stroke and no note text", () => {
    const spec: WhiteboardSpec = {
      ...baseSpec,
      frames: [
        {
          ...baseSpec.frames[0]!,
          notes: "secret presenter note",
          elements: [baseSpec.frames[0]!.elements[2]!]
        }
      ]
    };
    const { html } = renderWhiteboardHtml(spec);
    expect((html.match(/<path /g) ?? []).length).toBe(1);
    expect(html).toContain('d="M 0 0 L 10.25 5 L 20 12"');
    expect(html).not.toContain("secret presenter note");
  });

  it("marks a bold range as <strong>", () => {
    const { html } = renderWhiteboardHtml(baseSpec);
    expect(html).toContain("<strong>NORDLICHT</strong>");
  });

  it("composes overlapping full-range marks", () => {
    const { html } = renderWhiteboardHtml({
      ...baseSpec,
      frames: [
        {
          ...baseSpec.frames[0]!,
          elements: [
            {
              id: "rich",
              kind: "text",
              box: { x: 0, y: 0, width: 200, height: 40 },
              content: {
                text: "Both",
                marks: [
                  { start: 0, end: 4, mark: "bold" },
                  { start: 0, end: 4, mark: "italic" }
                ]
              },
              fontSize: 16,
              color: "#101010"
            }
          ]
        }
      ]
    });

    expect(html).toContain("<em><strong>Both</strong></em>");
  });

  it("omits hidden frames", () => {
    const spec: WhiteboardSpec = {
      ...baseSpec,
      frames: [{ ...baseSpec.frames[0]!, hidden: true }, ...baseSpec.frames]
    };
    const { html } = renderWhiteboardHtml(spec);
    expect(html.match(/data-mokun-frame=/g)?.length).toBe(1);
  });

  it("uses the spec board color and never emits editor chrome", () => {
    const { html } = renderWhiteboardHtml(baseSpec);
    expect(html).toContain("background:#f5f2ea");
    expect(html).not.toContain("Add an artboard");
    expect(html).not.toContain("tool-pill");
    expect(html).not.toContain("Working");
  });

  it("falls back to warm paper when the board color is invalid", () => {
    const { html } = renderWhiteboardHtml({
      ...baseSpec,
      board: { color: "tomato-ish" }
    });
    expect(html).toContain("background:#f4f0e8");
  });

  it("labels frames and keeps editor chrome out of the static board", () => {
    const saved = renderWhiteboardHtml(baseSpec).html;
    // Frame names are part of the board (Miro-style chips); editor chrome is
    // built by the editor script at runtime, never rendered into the page.
    expect(saved).toContain("data-mokun-frame-label");
    expect(saved).toContain("Poster");
    expect(saved).not.toContain("data-mokun-editor");
    expect(saved).not.toContain("wb-rail");
    expect(saved).toContain("box-shadow:");
    expect(saved).toContain("Iowan Old Style");
    expect(saved).toContain("SF Pro Text");
  });

  it("lets the spec choose a face and turn the card shadow off", () => {
    const spec: WhiteboardSpec = {
      ...baseSpec,
      board: { color: "#ffffff", font: "mono", shadow: "none", radius: 0 },
      frames: [
        {
          ...baseSpec.frames[0]!,
          elements: [
            {
              id: "t",
              kind: "text",
              box: { x: 8, y: 8, width: 200, height: 40 },
              content: "Label",
              fontSize: 14,
              color: "#1c140f",
              align: "center"
            }
          ]
        }
      ]
    };
    const { html } = renderWhiteboardHtml(spec);
    expect(html).toContain("ui-monospace");
    expect(html).toContain("text-align:center");
    expect(html).toContain("box-shadow:none");
    expect(html).toContain("border-radius:0px");
  });

  it("wraps a bullet list in a div so the parser does not hoist it out of a paragraph", () => {
    const spec: WhiteboardSpec = {
      ...baseSpec,
      frames: [
        {
          id: "f",
          name: "F",
          box: { x: 0, y: 0, width: 400, height: 300 },
          tweakIds: [],
          elements: [
            {
              id: "list",
              kind: "text",
              box: { x: 16, y: 16, width: 300, height: 120 },
              content: { text: "One\nTwo", list: "bullet" },
              fontSize: 14,
              color: "#1c140f"
            }
          ]
        }
      ]
    };
    const { html } = renderWhiteboardHtml(spec);
    expect(html).toContain('<div data-mokun-id="list"');
    expect(html).not.toContain('<p data-mokun-id="list"');
    expect(html).toContain("<ul><li>One</li><li>Two</li></ul>");
  });

  it("applies list marks using each item's local text offsets", () => {
    const { html } = renderWhiteboardHtml({
      ...baseSpec,
      frames: [
        {
          ...baseSpec.frames[0]!,
          elements: [
            {
              id: "list",
              kind: "text",
              box: { x: 0, y: 0, width: 200, height: 60 },
              content: {
                text: "First\nSecond",
                list: "bullet",
                marks: [{ start: 6, end: 12, mark: "bold" }]
              },
              fontSize: 16,
              color: "#101010"
            }
          ]
        }
      ]
    });

    expect(html).toContain("<li>First</li><li><strong>Second</strong></li>");
  });

  it("paints one shared color tweak on every bound frame", () => {
    const spec: WhiteboardSpec = {
      ...baseSpec,
      tweaks: [{ id: "accent", label: "Accent", kind: "color", value: "#00a3a1" }],
      frames: [
        { ...baseSpec.frames[0]!, id: "a", tweakIds: ["accent"], elements: [] },
        { ...baseSpec.frames[0]!, id: "b", name: "Schedule", tweakIds: ["accent"], elements: [] }
      ]
    };
    const { html } = renderWhiteboardHtml(spec);
    expect(html.match(/background:#00a3a1/g)?.length).toBe(2);
  });

  it("resolves sizeTweak and draws a wide line along its long axis", () => {
    const spec: WhiteboardSpec = {
      ...baseSpec,
      tweaks: [{ id: "size", label: "Size", kind: "number", value: 48, min: 8, max: 200 }],
      frames: [
        {
          id: "f",
          name: "F",
          box: { x: 0, y: 0, width: 400, height: 300 },
          tweakIds: ["size"],
          elements: [
            {
              id: "t",
              kind: "text",
              box: { x: 0, y: 0, width: 100, height: 40 },
              content: "Hi",
              fontSize: 16,
              color: "#101010",
              sizeTweak: "size"
            },
            {
              id: "ln",
              kind: "shape",
              shape: "line",
              box: { x: 10, y: 20, width: 200, height: 40 },
              fill: "#000000",
              stroke: "#101828",
              strokeWidth: 2
            }
          ]
        }
      ]
    };
    const { html } = renderWhiteboardHtml(spec);
    expect(html).toContain("font-size:48px");
    expect(html).toContain('viewBox="0 0 200 40"');
    expect(html).toContain("left:10px;top:20px;width:200px;height:40px");
    expect(html).toContain('d="M 0 20 L 200 20"');
    expect(html).toContain('pointer-events="stroke"');
  });

  it("escapes text content", () => {
    const { html } = renderWhiteboardHtml({
      ...baseSpec,
      frames: [
        {
          id: "f",
          name: "F",
          box: { x: 0, y: 0, width: 100, height: 100 },
          tweakIds: [],
          elements: [
            {
              id: "t",
              kind: "text",
              box: { x: 0, y: 0, width: 100, height: 40 },
              content: "<script>alert(1)</script>",
              fontSize: 16,
              color: "#101010"
            }
          ]
        }
      ]
    });
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("strokePathD", () => {
  it("builds a move + line path", () => {
    expect(
      strokePathD([
        { x: 1, y: 2 },
        { x: 3, y: 4 }
      ])
    ).toBe("M 1 2 L 3 4");
    expect(strokePathD([])).toBe("");
  });
});
