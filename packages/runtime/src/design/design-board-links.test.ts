import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { ArtifactPreviewPage, ArtifactPreviewUnit } from "../chat/chat-artifact-previews.js";
import { pageLinks } from "../tools/page-references.js";
import { WhiteboardEditSession } from "../whiteboard/whiteboard-edit.js";
import type { WhiteboardConnector } from "../whiteboard/whiteboard-spec-types.js";
import { reconcileDesignBoard } from "../projects/design-board.js";
import { deriveFlows, readDesignFlows } from "./design-board-links.js";

const SHOP = "artifacts/shop";

function unitOf(root: string, pages: Record<string, string>): ArtifactPreviewUnit {
  mkdirSync(path.join(root, SHOP), { recursive: true });
  const list: ArtifactPreviewPage[] = Object.entries(pages).map(([name, html]) => {
    const absolutePath = path.join(root, SHOP, `${name}.html`);
    writeFileSync(absolutePath, html);
    return { ref: `${SHOP}/${name}.html`, absolutePath, modifiedAt: 1, size: html.length };
  });
  return { sessionId: "chat-1", unit: SHOP, modifiedAt: 1, pages: list, exports: [], kind: "page" };
}

const key = (name: string) => `chat-1/${SHOP}/${name}.html`;
const derived = (connectors: WhiteboardConnector[] | undefined) =>
  (connectors ?? []).filter((item) => item.derived);

describe("deriveFlows", () => {
  it("reads relative, parent and directory links; one flow per page pair; no self or outside links", () => {
    const unit = unitOf(makeTempDirSync("mokun-links-"), { home: "", cart: "", pay: "" });
    const flows = deriveFlows([unit], (pageKey) =>
      pageKey === key("home")
        ? pageLinks(
            `<a href="cart.html#top">Cart</a><a href="./cart.html">again</a><a href="../shop/pay.html?x=1">Pay</a><a href="https://example.com/cart.html">out</a><a href="/pay.html">root</a><a href="#main">skip</a><a href="home.html">self</a><a href="missing.html">gone</a>`
          )
        : pageKey === key("cart")
          ? pageLinks(`<a href="pay.html">Pay</a>`)
          : []
    );
    expect(flows).toEqual([
      { from: key("home"), to: key("cart"), anchor: 'a[href="cart.html#top"]' },
      { from: key("home"), to: key("pay"), anchor: 'a[href="../shop/pay.html?x=1"]' },
      { from: key("cart"), to: key("pay"), anchor: 'a[href="pay.html"]' }
    ]);
  });
});

describe("readDesignFlows and the board", () => {
  it("lays one derived, anchored arrow per link between the folder's pages", async () => {
    const root = makeTempDirSync("mokun-links-");
    const unit = unitOf(root, {
      home: '<a href="cart.html">Shop</a>',
      cart: '<a href="pay.html" class="buy">Buy</a>',
      pay: "<p>Thanks</p>"
    });
    const flows = await readDesignFlows([unit]);
    const { spec } = reconcileDesignBoard(
      reconcileDesignBoard(emptyBoard(), [unit]).spec,
      [unit],
      new Set(),
      flows
    );
    const ids = new Map(
      (spec.elements ?? []).flatMap((element) =>
        element.kind === "page" ? [[element.page, element.id] as const] : []
      )
    );
    expect(derived(spec.connectors).map((item) => [item.from, item.to, item.anchor])).toEqual([
      [ids.get(key("home")), ids.get(key("cart")), 'a[href="cart.html"]'],
      [ids.get(key("cart")), ids.get(key("pay")), 'a[href="pay.html"]']
    ]);
    expect(derived(spec.connectors).every((item) => item.dash && item.style === "arrow")).toBe(
      true
    );
  });

  it("follows a changed link, drops a removed one, and never touches a drawn arrow", async () => {
    const root = makeTempDirSync("mokun-links-");
    const pages = {
      home: '<a href="cart.html">Shop</a><a href="pay.html">Pay</a>',
      cart: "<p>Cart</p>",
      pay: "<p>Thanks</p>"
    };
    const first = unitOf(root, pages);
    let board = reconcileDesignBoard(emptyBoard(), [first]).spec;
    board = reconcileDesignBoard(board, [first], new Set(), await readDesignFlows([first])).spec;
    const ids = new Map(
      (board.elements ?? []).flatMap((element) =>
        element.kind === "page" ? [[element.page, element.id] as const] : []
      )
    );
    expect(derived(board.connectors)).toHaveLength(2);

    // The user draws home → cart over its derived arrow, then pay's link goes and cart's anchor changes.
    const session = new WhiteboardEditSession(board);
    const drawn = derived(board.connectors).find((item) => item.to === ids.get(key("cart")))!;
    session.connect({ id: drawn.id, color: "#cc0000" });
    const second = unitOf(root, {
      ...pages,
      home: '<a class="shop" href="cart.html">Shop</a>'
    });
    const next = reconcileDesignBoard(
      session.spec,
      [second],
      new Set(),
      await readDesignFlows([second])
    );
    const mine = next.spec.connectors!.find((item) => item.id === drawn.id)!;
    expect(mine.derived).toBeUndefined();
    expect(mine.color).toBe("#cc0000");
    expect(derived(next.spec.connectors)).toEqual([]);
    expect(next.spec.connectors).toHaveLength(1);
    expect(next.changed).toBe(true);
  });

  it("re-anchors a derived arrow whose link changed and reports no change when nothing did", async () => {
    const root = makeTempDirSync("mokun-links-");
    const first = unitOf(root, { home: '<a href="cart.html">Shop</a>', cart: "<p>Cart</p>" });
    let board = reconcileDesignBoard(emptyBoard(), [first]).spec;
    board = reconcileDesignBoard(board, [first], new Set(), await readDesignFlows([first])).spec;
    const same = reconcileDesignBoard(board, [first], new Set(), await readDesignFlows([first]));
    expect(same.changed).toBe(false);
    const second = unitOf(root, {
      home: '<a id="go" href="./cart.html">Shop</a>',
      cart: "<p>Cart</p>"
    });
    const moved = reconcileDesignBoard(board, [second], new Set(), await readDesignFlows([second]));
    expect(moved.changed).toBe(true);
    expect(derived(moved.spec.connectors).map((item) => item.anchor)).toEqual([
      'a[href="./cart.html"]'
    ]);
  });

  it("without link facts the board's arrows are left alone", () => {
    const root = makeTempDirSync("mokun-links-");
    const unit = unitOf(root, { home: "<p>x</p>", cart: "<p>y</p>" });
    const board = reconcileDesignBoard(emptyBoard(), [unit]).spec;
    expect(reconcileDesignBoard(board, [unit]).changed).toBe(false);
  });
});

function emptyBoard() {
  return reconcileDesignBoard(
    { schemaVersion: 2, title: "Shop", board: { color: "#ffffff" }, tweaks: [], frames: [] },
    []
  ).spec;
}
