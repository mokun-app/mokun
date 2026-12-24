import { afterEach, describe, expect, it, vi } from "vitest";
import { WHITEBOARD_FONT_STACK } from "../whiteboard/whiteboard-design.js";
import type { WhiteboardElement, WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { drawText, layoutText, renderRegion, type TextStyle } from "./raster.js";

interface Op {
  op: string;
  args: unknown[];
  font: string;
  fillStyle: string;
  strokeStyle: string;
  shadowBlur: number;
  shadowColor: string;
  letterSpacing: string;
}

/** Records every draw call with the state it ran under; text is chars × size × 0.5 wide (bold × 1.2). */
class FakeContext {
  font = "400 10px sans-serif";
  fillStyle = "#000";
  strokeStyle = "#000";
  shadowBlur = 0;
  shadowColor = "transparent";
  shadowOffsetY = 0;
  letterSpacing = "0px";
  lineWidth = 1;
  lineCap = "butt";
  lineJoin = "miter";
  textAlign = "start";
  textBaseline = "alphabetic";
  globalAlpha = 1;
  ops: Op[] = [];
  private stack: Array<Record<string, unknown>> = [];

  measureText(text: string): { width: number } {
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] ?? 10);
    return { width: text.length * size * 0.5 * (/\b700\b/.test(this.font) ? 1.2 : 1) };
  }
  private record(op: string, args: unknown[]): void {
    const { font, fillStyle, strokeStyle, shadowBlur, shadowColor, letterSpacing } = this;
    this.ops.push({
      op,
      args,
      font,
      fillStyle,
      strokeStyle,
      shadowBlur,
      shadowColor,
      letterSpacing
    });
  }
  save(): void {
    const {
      font,
      fillStyle,
      strokeStyle,
      shadowBlur,
      shadowColor,
      shadowOffsetY,
      letterSpacing,
      textAlign,
      textBaseline
    } = this;
    this.stack.push({
      font,
      fillStyle,
      strokeStyle,
      shadowBlur,
      shadowColor,
      shadowOffsetY,
      letterSpacing,
      textAlign,
      textBaseline
    });
  }
  restore(): void {
    Object.assign(this, this.stack.pop() ?? {});
  }
  fillText(...args: unknown[]): void {
    this.record("fillText", args);
  }
  strokeText(...args: unknown[]): void {
    this.record("strokeText", args);
  }
  fillRect(...args: unknown[]): void {
    this.record("fillRect", args);
  }
  fill(...args: unknown[]): void {
    this.record("fill", args);
  }
  stroke(...args: unknown[]): void {
    this.record("stroke", args);
  }
  beginPath(): void {}
  closePath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  arcTo(): void {}
  arc(): void {}
  rect(): void {}
  clip(): void {}
  scale(): void {}
  translate(): void {}
  rotate(): void {}
  setLineDash(): void {}
  drawImage(...args: unknown[]): void {
    this.record("drawImage", args);
  }
}

const g = () => new FakeContext() as unknown as CanvasRenderingContext2D & FakeContext;
const base: TextStyle = {
  size: 10,
  color: "#123456",
  family: "Test",
  lineHeight: 1.5,
  align: "left"
};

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

describe("layoutText across scripts", () => {
  it("wraps text written without spaces and cuts a word wider than the line", () => {
    // 5 px per char at 10 px: a 30 px line holds six characters.
    for (const text of [
      "東京は日本の首都です人口は多い",
      "Привет большой мир сегодня",
      "مدينة كبيرة جدا في العالم"
    ]) {
      const lines = layoutText(g(), text, 30, base);
      expect(lines.length).toBeGreaterThan(1);
      for (const line of lines) expect(line.width).toBeLessThanOrEqual(30);
    }
    const word = layoutText(g(), "x".repeat(20), 30, base);
    expect(word.map((line) => line.pieces.map((piece) => piece.text).join("")).join("")).toBe(
      "x".repeat(20)
    );
    expect(word.length).toBeGreaterThan(1);
  });
});

describe("layoutText", () => {
  it("measures a partial bold run in its own font and keeps marks per piece", () => {
    const lines = layoutText(
      g(),
      { text: "ab cd ef", marks: [{ start: 3, end: 5, mark: "bold" }] },
      1000,
      base
    );
    expect(lines).toHaveLength(1);
    const pieces = lines[0]!.pieces.map((piece) => ({
      text: piece.text,
      bold: piece.marks.has("bold"),
      width: piece.width
    }));
    expect(pieces).toEqual([
      { text: "ab ", bold: false, width: 15 },
      { text: "cd", bold: true, width: 12 },
      { text: " ef", bold: false, width: 15 }
    ]);
    expect(lines[0]!.pieces[1]!.font).toBe("700 10px Test");
    expect(lines[0]!.width).toBe(42);
  });

  it("wraps across styled runs and trims the line end", () => {
    // 5 px per char at 10 px: "aaa " is 20 px, so "bbb" (35 px total) overflows a 30 px line.
    const lines = layoutText(
      g(),
      { text: "aaa bbb ccc", marks: [{ start: 4, end: 11, mark: "italic" }] },
      30,
      base
    );
    expect(lines.map((line) => line.pieces.map((piece) => piece.text).join("|"))).toEqual([
      "aaa",
      "bbb",
      "ccc"
    ]);
    expect(lines[0]!.width).toBe(15);
    expect(lines[1]!.pieces[0]!.font).toBe("italic 400 10px Test");
  });

  it("splits paragraphs on newlines inside a run and prefixes list items", () => {
    expect(
      layoutText(g(), { text: "a\nb", marks: [{ start: 0, end: 3, mark: "bold" }] }, 100, base)
    ).toHaveLength(2);
    const list = layoutText(
      g(),
      { text: "one\n\ntwo", list: "number", marks: [{ start: 5, end: 8, mark: "bold" }] },
      1000,
      base
    );
    expect(list.map((line) => line.pieces.map((piece) => piece.text).join(""))).toEqual([
      "1.  one",
      "2.  two"
    ]);
    expect(list[1]!.pieces[1]!.marks.has("bold")).toBe(true);
  });
});

describe("drawText", () => {
  it("draws each run with its font and underlines a partial link in the text color", () => {
    const ctx = g();
    drawText(
      ctx,
      { text: "go here now", marks: [{ start: 3, end: 7, mark: "link", href: "https://x.test" }] },
      { x: 0, y: 0, width: 1000, height: 100 },
      base
    );
    const texts = ctx.ops
      .filter((op) => op.op === "fillText")
      .map((op) => [op.args[0], op.args[1]]);
    expect(texts).toEqual([
      ["go ", 0],
      ["here", 15],
      [" now", 35]
    ]);
    const rules = ctx.ops.filter((op) => op.op === "fillRect");
    expect(rules).toHaveLength(1);
    expect(rules[0]!.args[0]).toBe(15);
    expect(rules[0]!.args[2]).toBe(20);
    expect(rules[0]!.fillStyle).toBe("#123456");
  });

  it("aligns each line by its measured width and applies tracking as letter spacing", () => {
    const ctx = g();
    drawText(
      ctx,
      "abcd",
      { x: 10, y: 0, width: 100, height: 20 },
      { ...base, align: "right", tracking: 0.1 }
    );
    const text = ctx.ops.find((op) => op.op === "fillText")!;
    expect(text.args[1]).toBe(10 + 100 - 20);
    expect(text.letterSpacing).toBe("1px");
  });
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
