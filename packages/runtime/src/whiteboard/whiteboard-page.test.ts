import { describe, expect, it } from "vitest";

import { buildWhiteboardDocument, readWhiteboardDocument } from "./whiteboard-document.js";
import { mergeWhiteboardSpec } from "./whiteboard-edit-merge.js";
import { outlineWhiteboard, whiteboardHints } from "./whiteboard-lint.js";
import { mergeWhiteboard3 } from "./whiteboard-merge3.js";
import { applyWhiteboardOps } from "./whiteboard-ops.js";
import {
  defaultPageBox,
  formatWhiteboardPage,
  parseWhiteboardPage,
  whiteboardPageName
} from "./whiteboard-page-ref.js";
import { renderWhiteboardHtml } from "./whiteboard-render.js";
import { normalizeWhiteboardSpec, type WhiteboardElement } from "./whiteboard-spec.js";

const HOME = "chat-1/artifacts/shop/home.html";
const CART = "chat-1/artifacts/shop/cart.html";

type PageElement = Extract<WhiteboardElement, { kind: "page" }>;

function pages(spec: { elements?: WhiteboardElement[] }): PageElement[] {
  return (spec.elements ?? []).filter((element): element is PageElement => element.kind === "page");
}

function board() {
  return normalizeWhiteboardSpec({
    title: "Shop",
    elements: [
      {
        id: "home",
        kind: "page",
        page: HOME,
        title: "Home",
        box: { x: 40, y: 40, width: 340, height: 241 }
      },
      {
        id: "cart",
        kind: "page",
        page: CART,
        device: "phone",
        box: { x: 440, y: 40, width: 156, height: 366 }
      }
    ]
  }).spec;
}

describe("page reference grammar", () => {
  it("reads the path the preview route names and nothing else", () => {
    expect(parseWhiteboardPage(HOME)).toEqual({
      sessionId: "chat-1",
      ref: "artifacts/shop/home.html"
    });
    expect(formatWhiteboardPage(parseWhiteboardPage(` ${HOME} `)!)).toBe(HOME);
    for (const bad of [
      "artifacts/shop/home.html",
      "chat-1/uploads/home.html",
      "chat-1/artifacts/shop/home.md",
      "chat-1/artifacts/../secret.html",
      "chat-1/artifacts/.mokun/thumbs/home.html",
      "chat-1/artifacts/a b/home.html",
      "chat-1/artifacts//home.html",
      "../chat-1/artifacts/home.html",
      `chat-1/artifacts/${"x".repeat(500)}.html`,
      42
    ])
      expect(parseWhiteboardPage(bad), String(bad)).toBeUndefined();
  });

  it("names a page by its file and sizes a tile by its device", () => {
    expect(whiteboardPageName(HOME)).toBe("home");
    expect(defaultPageBox(undefined)).toEqual({ width: 340, height: 241 });
    const phone = defaultPageBox("phone");
    expect(phone.height - 28).toBeGreaterThan(phone.width * 2);
    expect(defaultPageBox("tablet").width).toBeLessThan(defaultPageBox(undefined).width);
  });
});

describe("page element in the spec", () => {
  it("round-trips through normalize, JSON and the board file as version 2", () => {
    const spec = board();
    expect(spec.schemaVersion).toBe(2);
    expect(pages(spec).map((p) => [p.id, p.page, p.title, p.device])).toEqual([
      ["home", HOME, "Home", undefined],
      ["cart", CART, undefined, "phone"]
    ]);
    expect(normalizeWhiteboardSpec(JSON.parse(JSON.stringify(spec))).spec).toEqual(spec);
    const html = buildWhiteboardDocument(spec, { boardId: "b1" });
    expect(readWhiteboardDocument(html)?.spec).toEqual(spec);
  });

  it("reads a version-1 board as is and writes it as version 2", () => {
    const old = {
      schemaVersion: 1,
      title: "Old",
      board: { color: "#f4f0e8" },
      tweaks: [],
      frames: [],
      elements: [
        {
          id: "n",
          kind: "sticky",
          box: { x: 0, y: 0, width: 200, height: 200 },
          content: "Note",
          color: "#fef3bd",
          fontSize: 18
        }
      ]
    };
    const spec = normalizeWhiteboardSpec(old).spec;
    expect(spec.schemaVersion).toBe(2);
    expect(spec.elements).toHaveLength(1);
    expect(spec.elements![0]).toMatchObject({ id: "n", kind: "sticky", content: "Note" });
  });

  it("drops a page that names no previewable page, with the form that works", () => {
    const { spec, dropped, rejected } = normalizeWhiteboardSpec({
      elements: [
        { kind: "page", page: "artifacts/home.html" },
        { kind: "page", page: HOME, device: "watch" },
        { page: CART, x: 10, y: 20 }
      ]
    });
    expect(pages(spec).map((p) => p.page)).toEqual([HOME, CART]);
    expect(pages(spec)[0]!.device).toBeUndefined();
    expect([...dropped, ...rejected].join("\n")).toMatch(/page needs ref "<chatId>\/artifacts/);
    expect([...dropped, ...rejected].join("\n")).toMatch(/device "watch"/);
    // A page sent without a box takes the size its device asks for, at the flow position.
    expect(pages(spec)[1]!.box.width).toBe(defaultPageBox(undefined).width);
  });

  it("keeps the missing mark and nothing of the page's markup", () => {
    const spec = normalizeWhiteboardSpec({
      elements: [
        {
          id: "p",
          kind: "page",
          page: HOME,
          missing: true,
          html: "<script>x</script>",
          src: "data:x"
        }
      ]
    }).spec;
    expect(spec.elements![0]).toEqual({
      id: "p",
      kind: "page",
      page: HOME,
      missing: true,
      box: expect.any(Object)
    });
    expect(JSON.stringify(spec)).not.toContain("script");
  });
});

describe("page element rendering", () => {
  it("draws a title strip and a picture slot, escaping the title", () => {
    const spec = normalizeWhiteboardSpec({
      elements: [
        { id: "p", kind: "page", page: HOME, title: "<b>Home</b>", device: "tablet", x: 0, y: 0 }
      ]
    }).spec;
    const { html } = renderWhiteboardHtml(spec, {});
    expect(html).toContain('data-mokun-kind="page"');
    expect(html).toContain(`data-mokun-page="${HOME}"`);
    expect(html).toContain("&lt;b&gt;Home&lt;/b&gt;");
    expect(html).not.toContain("<b>Home</b>");
    expect(html).toContain("data-mokun-page-device");
  });

  it("marks a page the design no longer has", () => {
    const spec = normalizeWhiteboardSpec({
      elements: [{ id: "p", kind: "page", page: HOME, missing: true, x: 0, y: 0 }]
    }).spec;
    const { html } = renderWhiteboardHtml(spec, {});
    expect(html).toContain("data-mokun-missing");
    expect(html).toContain("Page removed");
  });
});

describe("page element edits", () => {
  it("adds, moves, resizes and removes a page through the edit ops", () => {
    const base = normalizeWhiteboardSpec({ title: "Shop" }).spec;
    const added = applyWhiteboardOps(base, [
      { op: "add", frame: "board", kind: "page", page: HOME, title: "Home", x: 40, y: 60 },
      { op: "add", frame: "board", page: CART, device: "phone", x: 500, y: 60 }
    ]);
    expect(added.errors).toEqual([]);
    const [home, cart] = pages(added.spec);
    expect(home).toMatchObject({ page: HOME, title: "Home", box: { x: 40, y: 60 } });
    expect(cart).toMatchObject({ page: CART, device: "phone" });

    const moved = applyWhiteboardOps(added.spec, [
      { op: "move", id: home!.id, x: 100, y: 120 },
      { op: "resize", id: home!.id, width: 500, height: 330 },
      { op: "update", id: cart!.id, title: "Cart" }
    ]);
    expect(moved.errors).toEqual([]);
    expect(pages(moved.spec)[0]).toMatchObject({
      page: HOME,
      box: { x: 100, y: 120, width: 500, height: 330 }
    });
    expect(pages(moved.spec)[1]!.title).toBe("Cart");

    const removed = applyWhiteboardOps(moved.spec, [{ op: "remove", id: home!.id }]);
    expect(pages(removed.spec).map((p) => p.page)).toEqual([CART]);
  });

  it("keeps a page element through a full-spec edit that omits it", () => {
    const merged = mergeWhiteboardSpec(board(), { title: "Shop v2", elements: [] });
    expect(pages(merged.spec)).toHaveLength(2);
  });

  it("refuses an update that points a page at nothing", () => {
    const result = applyWhiteboardOps(board(), [{ op: "update", id: "home", page: "nope.html" }]);
    expect(pages(result.spec).find((p) => p.id === "home")!.page).toBe(HOME);
    expect([...result.dropped, ...result.errors].join("\n")).toMatch(/page needs ref/);
  });
});

describe("page element merge", () => {
  it("lands concurrent moves of two different pages", () => {
    const base = board();
    const mine = structuredClone(base);
    pages(mine)[0]!.box.x = 200;
    const theirs = structuredClone(base);
    pages(theirs)[1]!.box.y = 300;
    const { spec, conflicts } = mergeWhiteboard3(base, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(pages(spec).map((p) => [p.id, p.box.x, p.box.y])).toEqual([
      ["home", 200, 40],
      ["cart", 440, 300]
    ]);
  });

  it("reports one page moved on both sides and keeps the editor's place", () => {
    const base = board();
    const mine = structuredClone(base);
    pages(mine)[0]!.box.x = 80;
    const theirs = structuredClone(base);
    pages(theirs)[0]!.box.x = 90;
    const { spec, conflicts } = mergeWhiteboard3(base, mine, theirs);
    expect(conflicts).toEqual(["home"]);
    expect(pages(spec)[0]!.box.x).toBe(80);
  });

  it("takes a page added on one side and one removed on the other", () => {
    const base = board();
    const mine = structuredClone(base);
    mine.elements = pages(mine).filter((p) => p.id !== "cart");
    const theirs = structuredClone(base);
    theirs.elements = [
      ...pages(theirs),
      ...normalizeWhiteboardSpec({
        elements: [
          { id: "pay", kind: "page", page: "chat-1/artifacts/shop/pay.html", x: 40, y: 400 }
        ]
      }).spec.elements!
    ];
    const { spec, conflicts } = mergeWhiteboard3(base, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(pages(spec).map((p) => p.id)).toEqual(["home", "pay"]);
  });
});

describe("page element lint", () => {
  it("reports pages gone from the design, keeps them listed, and says how to clear one", () => {
    const spec = board();
    pages(spec)[1]!.missing = true;
    const hints = whiteboardHints(spec);
    expect(hints[0]).toMatch(/1 page on the board no longer exists in the design \(cart "cart"\)/);
    expect(hints[0]).toContain('{op:"remove", id:"cart"}');
    const outline = outlineWhiteboard(spec);
    expect(outline).toContain(`cart page "cart" ${CART} phone MISSING`);
    expect(outline).toContain(`home page "Home" ${HOME}`);
    expect(whiteboardHints(board()).some((hint) => hint.includes("no longer exist"))).toBe(false);
  });
});
