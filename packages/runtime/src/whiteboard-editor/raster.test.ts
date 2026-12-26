import { afterEach, describe, expect, it, vi } from "vitest";
import { WHITEBOARD_FONT_STACK } from "../whiteboard/whiteboard-design.js";
import type { WhiteboardElement, WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { renderRegion } from "./raster.js";
import { FakeContext } from "./test-support/fake-canvas-context.js";

function spec(
  elements: WhiteboardElement[],
  frame: Partial<WhiteboardSpec["frames"][number]> = {},
  tweaks: WhiteboardSpec["tweaks"] = []
): WhiteboardSpec {
  return {
    schemaVersion: 2,
    title: "t",
    board: { color: "#f4f0e8" },
    tweaks,
    frames: [
      {
        id: "f",
        name: "F",
        box: { x: 100, y: 100, width: 400, height: 300 },
        tweakIds: [],
        elements,
        ...frame
      }
    ]
  };
}

async function render(
  board: WhiteboardSpec,
  options: Parameters<typeof renderRegion>[1] = {}
): Promise<FakeContext> {
  const ctx = new FakeContext();
  vi.stubGlobal("document", {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx })
  });
  vi.stubGlobal("Path2D", class {});
  await renderRegion(board, { scale: 1, ...options });
  return ctx;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("renderRegion", () => {
  it("honors left/right alignment on sticky and shape text", async () => {
    const ctx = await render(
      spec([
        {
          id: "s",
          kind: "sticky",
          box: { x: 0, y: 0, width: 200, height: 200 },
          content: "hi",
          color: "#fef3bd",
          fontSize: 10,
          align: "left"
        },
        {
          id: "r",
          kind: "shape",
          shape: "rect",
          box: { x: 0, y: 220, width: 200, height: 60 },
          fill: "#fff",
          stroke: "#000",
          strokeWidth: 1,
          content: "yo",
          fontSize: 10,
          align: "right"
        }
      ])
    );
    const texts = ctx.ops.filter(
      (op) => op.op === "fillText" && (op.args[0] === "hi" || op.args[0] === "yo")
    );
    expect(texts[0]!.args[1]).toBe(100 + 16);
    const yo = texts[1]!;
    expect(Number(yo.args[1]) + 10).toBeGreaterThan(100 + 150);
  });

  it("types a text element from its size tweak, like the HTML renderer", async () => {
    const ctx = await render(
      spec(
        [
          {
            id: "t",
            kind: "text",
            box: { x: 0, y: 0, width: 300, height: 60 },
            content: "Title",
            fontSize: 16,
            color: "#111111",
            sizeTweak: "sz"
          }
        ],
        {},
        [{ id: "sz", label: "Size", kind: "number", value: 32 }]
      )
    );
    const title = ctx.ops.find((op) => op.op === "fillText" && op.args[0] === "Title")!;
    expect(title.font).toBe(`400 32px ${WHITEBOARD_FONT_STACK.serif}`);
    expect(title.letterSpacing).toBe(`${-0.022 * 32}px`);
  });

  it("draws no frame shadow or ring for shadow none, and the hairline ring by default", async () => {
    const none = await render(spec([], { shadow: "none" }));
    expect(none.ops.filter((op) => op.op === "fill").every((op) => op.shadowBlur === 0)).toBe(true);
    expect(none.ops.some((op) => op.op === "stroke")).toBe(false);
    const hairline = await render(spec([]));
    expect(
      hairline.ops.some(
        (op) => op.op === "fill" && op.shadowBlur === 24 && op.shadowColor === "rgba(40,24,12,.035)"
      )
    ).toBe(true);
    expect(
      hairline.ops.some((op) => op.op === "stroke" && op.strokeStyle === "rgba(62,42,28,.10)")
    ).toBe(true);
  });
});

describe("renderRegion: design pages", () => {
  const page = (extra: Record<string, unknown> = {}): WhiteboardElement =>
    ({
      id: "p",
      kind: "page",
      page: "chat-1/artifacts/shop/home.html",
      box: { x: 10, y: 10, width: 200, height: 150 },
      ...extra
    }) as WhiteboardElement;

  it("draws the title strip, and the host's picture under it scaled to the width", async () => {
    vi.stubGlobal(
      "Image",
      class {
        naturalWidth = 400;
        naturalHeight = 250;
        onload: (() => void) | undefined;
        onerror: (() => void) | undefined;
        set src(_value: string) {
          queueMicrotask(() => this.onload?.());
        }
      }
    );
    const asked: Array<[string, string | undefined]> = [];
    const ctx = await render(spec([page({ title: "Home", device: "phone" })]), {
      pagePicture: (ref, device) => {
        asked.push([ref, device]);
        return "data:image/jpeg;base64,AAAA";
      }
    });
    expect(asked).toEqual([["chat-1/artifacts/shop/home.html", "phone"]]);
    expect(ctx.ops.some((op) => op.op === "fillText" && op.args[0] === "Home")).toBe(true);
    const picture = ctx.ops.find((op) => op.op === "drawImage")!;
    // Width fits the tile (200), the 400×250 picture keeps its ratio from the top of the area.
    expect(picture.args.slice(3)).toEqual([200, 125]);
  });

  it("falls back to the file name without a title or a picture, and marks a missing page", async () => {
    const plain = await render(spec([page()]));
    expect(plain.ops.some((op) => op.op === "fillText" && op.args[0] === "home")).toBe(true);
    expect(plain.ops.some((op) => op.op === "drawImage")).toBe(false);
    const gone = await render(spec([page({ missing: true })]), { pagePicture: () => "data:x" });
    expect(gone.ops.some((op) => op.op === "fillText" && op.args[0] === "Page removed")).toBe(true);
    expect(gone.ops.some((op) => op.op === "drawImage")).toBe(false);
  });
});
