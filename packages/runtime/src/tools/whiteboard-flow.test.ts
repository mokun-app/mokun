import { describe, expect, it } from "vitest";

import { WhiteboardEditSession } from "./whiteboard-edit.js";
import { mergeWhiteboard3 } from "./whiteboard-merge3.js";
import { normalizeWhiteboardSpec } from "./whiteboard-spec.js";
import type { WhiteboardSpec } from "./whiteboard-spec-types.js";

const HOME = "chat-1/artifacts/shop/home.html";
const CART = "chat-1/artifacts/shop/cart.html";

function board(connectors: unknown[] = []): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Shop",
    elements: [
      { id: "home", kind: "page", page: HOME, x: 0, y: 0, w: 340, h: 241 },
      { id: "cart", kind: "page", page: CART, x: 400, y: 0, w: 340, h: 241 },
      { id: "pay", kind: "page", page: "chat-1/artifacts/shop/pay.html", x: 800, y: 0 }
    ],
    connectors
  }).spec;
}

describe("flow arrows between pages", () => {
  it("keeps the anchor selector and the derived mark on attached ends only", () => {
    const { connectors } = board([
      { id: "a", from: "home", to: "cart", anchor: ' a[href="cart.html"] ', derived: true },
      { id: "b", fromPoint: { x: 0, y: 0 }, to: "pay", anchor: "button", derived: true }
    ]);
    expect(connectors?.[0]).toMatchObject({ anchor: 'a[href="cart.html"]', derived: true });
    expect(connectors?.[1]?.anchor).toBeUndefined();
    expect(connectors?.[1]?.derived).toBeUndefined();
  });

  it("a connect op names the anchor, and touching a derived flow makes it the user's", () => {
    const session = new WhiteboardEditSession(
      board([{ id: "a", from: "home", to: "cart", derived: true }])
    );
    session.connect({ id: "a", anchor: "#buy" });
    expect(session.spec.connectors?.[0]).toMatchObject({ anchor: "#buy" });
    expect(session.spec.connectors?.[0]?.derived).toBeUndefined();
    expect(session.errors).toEqual([]);
  });

  it("merges a flow added on one side and re-anchored on the other", () => {
    const start = board([{ id: "a", from: "home", to: "cart", anchor: "#buy" }]);
    const mine = structuredClone(start);
    mine.connectors = [
      ...(mine.connectors ?? []),
      { id: "b", from: "cart", to: "pay", color: "#5f6b7a", style: "arrow" }
    ];
    const theirs = structuredClone(start);
    theirs.connectors![0]!.anchor = "#checkout";
    const { spec, conflicts } = mergeWhiteboard3(start, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(spec.connectors?.map((item) => `${item.id}:${item.anchor ?? ""}`)).toEqual([
      "a:#checkout",
      "b:"
    ]);
  });

  it("drops a flow whose page the other side removed", () => {
    const start = board([{ id: "a", from: "home", to: "cart" }]);
    const mine = structuredClone(start);
    mine.elements = mine.elements!.filter((element) => element.id !== "cart");
    const { spec, conflicts } = mergeWhiteboard3(start, mine, structuredClone(start));
    expect(spec.connectors ?? []).toEqual([]);
    expect(conflicts).toEqual(["a"]);
  });
});
