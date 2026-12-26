import { describe, expect, it } from "vitest";

import type { ArtifactPreviewPage, ArtifactPreviewUnit } from "../chat/chat-artifact-previews.js";
import { mergeWhiteboard3 } from "../whiteboard/whiteboard-merge3.js";
import { whiteboardHints } from "../whiteboard/whiteboard-lint.js";
import { defaultPageBox } from "../whiteboard/whiteboard-page-ref.js";
import { WHITEBOARD_LIMITS, type WhiteboardElement } from "../whiteboard/whiteboard-spec.js";
import { emptyDesignBoard, reconcileDesignBoard } from "./design-board.js";

const designBoardLayout = (units: readonly ArtifactPreviewUnit[], title: string) =>
  reconcileDesignBoard(emptyDesignBoard(title), units);

function page(ref: string, title?: string): ArtifactPreviewPage {
  return {
    ref,
    absolutePath: `/nowhere/${ref}`,
    modifiedAt: 1,
    size: 10,
    ...(title ? { title } : {})
  };
}

function unit(
  sessionId: string,
  folder: string,
  refs: Array<[string, string?]>
): ArtifactPreviewUnit {
  return {
    sessionId,
    unit: `artifacts/${folder}`,
    modifiedAt: 1,
    pages: refs.map(([name, title]) => page(`artifacts/${folder}/${name}.html`, title)),
    exports: [],
    kind: "page"
  };
}

/** Two folders of an invented shop design: a landing page in three variants and a checkout flow. */
function listing(): ArtifactPreviewUnit[] {
  return [
    unit("chat-1", "landing-page", [["a-calm", "A · Calm"], ["b-bold", "B · Bold"], ["c-dense"]]),
    unit("chat-2", "checkout_flow", [
      ["cart", "Cart"],
      ["pay", "Payment"]
    ])
  ];
}

type Page = Extract<WhiteboardElement, { kind: "page" }>;

const pagesOf = (elements: WhiteboardElement[] | undefined): Page[] =>
  (elements ?? []).filter((element): element is Page => element.kind === "page");
const textsOf = (elements: WhiteboardElement[] | undefined): string[] =>
  (elements ?? []).flatMap((element) => (element.kind === "text" ? [String(element.content)] : []));

describe("designBoardLayout", () => {
  it("lays a row per artifact folder out under its title, variants side by side", () => {
    const { spec, added, missing, omitted } = designBoardLayout(listing(), "Shop");
    expect(spec.title).toBe("Shop");
    expect(spec.schemaVersion).toBe(2);
    expect(added).toEqual([
      "chat-1/artifacts/landing-page/a-calm.html",
      "chat-1/artifacts/landing-page/b-bold.html",
      "chat-1/artifacts/landing-page/c-dense.html",
      "chat-2/artifacts/checkout_flow/cart.html",
      "chat-2/artifacts/checkout_flow/pay.html"
    ]);
    expect(missing).toEqual([]);
    expect(omitted).toBe(0);
    expect(textsOf(spec.elements)).toEqual(["landing page", "checkout flow"]);

    const pages = pagesOf(spec.elements);
    expect(pages.map((p) => p.title)).toEqual([
      "A · Calm",
      "B · Bold",
      undefined,
      "Cart",
      "Payment"
    ]);
    const tile = defaultPageBox(undefined);
    // One row per folder: shared y inside it, increasing x, a gap between tiles.
    const [a, b, c, cart, pay] = pages.map((p) => p.box);
    expect(new Set([a!.y, b!.y, c!.y]).size).toBe(1);
    expect(b!.x).toBeGreaterThan(a!.x + tile.width);
    expect(c!.x).toBeGreaterThan(b!.x + tile.width);
    expect(cart!.y).toBeGreaterThan(a!.y + tile.height);
    expect(pay!.y).toBe(cart!.y);
    expect(cart!.x).toBe(a!.x);
    // The title sits above its row, clear of the tiles.
    const titles = (spec.elements ?? []).filter((e) => e.kind === "text");
    expect(
      titles[0]!.kind === "text" && titles[0]!.box.y + titles[0]!.box.height
    ).toBeLessThanOrEqual(a!.y);
  });

  it("makes no board content out of an empty design and never puts markup in the file", () => {
    const empty = designBoardLayout([], "Shop");
    expect(empty.spec.elements).toBeUndefined();
    expect(empty.changed).toBe(false);
    const json = JSON.stringify(designBoardLayout(listing(), "Shop").spec);
    expect(json).not.toContain("<html");
  });

  it("wraps a long folder into further rows without covering anything", () => {
    const many = unit(
      "chat-1",
      "set",
      Array.from({ length: 12 }, (_, index) => [`post-${index + 1}`] as [string])
    );
    const { spec } = designBoardLayout([many], "Posts");
    const boxes = pagesOf(spec.elements).map((p) => p.box);
    expect(boxes).toHaveLength(12);
    expect(new Set(boxes.map((box) => box.y)).size).toBeGreaterThan(1);
    for (const [index, box] of boxes.entries())
      for (const other of boxes.slice(index + 1))
        expect(
          box.x < other.x + other.width &&
            other.x < box.x + box.width &&
            box.y < other.y + other.height &&
            other.y < box.y + box.height
        ).toBe(false);
  });
});

describe("reconcileDesignBoard", () => {
  it("changes nothing when the board already holds every page", () => {
    const first = designBoardLayout(listing(), "Shop");
    const again = reconcileDesignBoard(first.spec, listing());
    expect(again.changed).toBe(false);
    expect(again.added).toEqual([]);
    expect(again.spec).toEqual(first.spec);
  });

  it("puts a new variant right of its folder's last page, and a new folder in a titled row below", () => {
    const first = designBoardLayout(listing(), "Shop").spec;
    const grown = listing();
    grown[1]!.pages.push(page("artifacts/checkout_flow/done.html", "Done"));
    grown.push(unit("chat-1", "emails", [["welcome", "Welcome"]]));
    const result = reconcileDesignBoard(first, grown);
    expect(result.added).toEqual([
      "chat-2/artifacts/checkout_flow/done.html",
      "chat-1/artifacts/emails/welcome.html"
    ]);
    const before = pagesOf(first.elements);
    const after = pagesOf(result.spec.elements);
    // Nothing that was there moved.
    expect(after.slice(0, before.length)).toEqual(before);
    const [done, welcome] = after.slice(before.length);
    const pay = before.find((p) => p.title === "Payment")!;
    expect(done!.box.y).toBe(pay.box.y);
    expect(done!.box.x).toBeGreaterThan(pay.box.x + pay.box.width);
    expect(welcome!.box.y).toBeGreaterThan(pay.box.y + pay.box.height);
    expect(textsOf(result.spec.elements)).toEqual(["landing page", "checkout flow", "emails"]);
  });

  it("goes to the next free spot when a page was dragged into the space beside its folder", () => {
    const first = designBoardLayout(listing(), "Shop").spec;
    const pay = pagesOf(first.elements).find((p) => p.title === "Payment")!;
    const squatter = {
      id: "note",
      kind: "sticky" as const,
      box: { x: pay.box.x + pay.box.width + 40, y: pay.box.y, width: 200, height: 200 },
      content: "keep clear",
      color: "#fef3bd",
      fontSize: 18
    };
    first.elements = [...(first.elements ?? []), squatter];
    const grown = listing();
    grown[1]!.pages.push(page("artifacts/checkout_flow/done.html", "Done"));
    const result = reconcileDesignBoard(first, grown);
    const done = pagesOf(result.spec.elements).find((p) => p.title === "Done")!;
    expect(done.box.y).toBeGreaterThan(squatter.box.y + squatter.box.height);
    expect(result.spec.elements!.find((e) => e.id === "note")).toEqual(squatter);
  });

  it("marks a removed page missing, keeps it where it is, and clears the mark when it returns", () => {
    const first = designBoardLayout(listing(), "Shop").spec;
    const without = listing();
    without[0]!.pages.splice(1, 1);
    const gone = reconcileDesignBoard(first, without);
    const ids = pagesOf(first.elements);
    const bold = pagesOf(gone.spec.elements).find((p) => p.title === "B · Bold")!;
    expect(gone.changed).toBe(true);
    expect(gone.added).toEqual([]);
    expect(gone.missing).toEqual([bold.id]);
    expect(bold.missing).toBe(true);
    expect(bold.box).toEqual(ids.find((p) => p.title === "B · Bold")!.box);
    expect(pagesOf(gone.spec.elements)).toHaveLength(5);
    expect(whiteboardHints(gone.spec)[0]).toMatch(/1 page on the board no longer exists/);

    // Reported again, not re-written, on the next pass.
    const twice = reconcileDesignBoard(gone.spec, without);
    expect(twice.changed).toBe(false);
    expect(twice.missing).toEqual([bold.id]);

    const back = reconcileDesignBoard(gone.spec, listing());
    expect(back.missing).toEqual([]);
    expect(back.added).toEqual([]);
    expect(pagesOf(back.spec.elements).some((p) => p.missing)).toBe(false);
  });

  it("flags again a page whose missing mark an editor save lost in a merge", () => {
    const first = designBoardLayout(listing(), "Shop").spec;
    const without = listing();
    without[1]!.pages.splice(0, 1);
    const flagged = reconcileDesignBoard(first, without).spec;
    const mine = structuredClone(first);
    pagesOf(mine.elements)[3]!.box.x += 10; // the editor moved the same page meanwhile
    const merged = mergeWhiteboard3(first, mine, flagged);
    expect(merged.conflicts).toContain(pagesOf(first.elements)[3]!.id);
    expect(reconcileDesignBoard(merged.spec, without).missing).toEqual([
      pagesOf(first.elements)[3]!.id
    ]);
  });

  it("places no more pages than the board holds and says how many it left out", () => {
    const base = designBoardLayout([], "Shop").spec;
    base.elements = Array.from({ length: WHITEBOARD_LIMITS.freeElements - 2 }, (_, index) => ({
      id: `pad${index}`,
      kind: "emoji" as const,
      box: { x: 5000 + index, y: 5000, width: 1, height: 1 },
      emoji: "👍"
    }));
    const result = reconcileDesignBoard(base, listing());
    expect(result.omitted).toBeGreaterThan(0);
    expect(result.added.length + result.omitted).toBeGreaterThanOrEqual(5);
    expect(result.spec.elements!.length).toBeLessThanOrEqual(WHITEBOARD_LIMITS.freeElements);
  });

  it("takes a hidden page off the board, keeps the rest in place, and re-places it once shown", () => {
    const first = designBoardLayout(listing(), "Shop").spec;
    const hidden = new Set(["chat-1/artifacts/landing-page/b-bold.html"]);
    const away = reconcileDesignBoard(first, listing(), hidden);
    expect(away.changed).toBe(true);
    expect(away.missing).toEqual([]);
    expect(pagesOf(away.spec.elements).map((p) => p.title ?? p.page)).not.toContain("B · Bold");
    expect(pagesOf(away.spec.elements)).toHaveLength(4);
    const calm = (spec: typeof first) => pagesOf(spec.elements).find((p) => p.title === "A · Calm");
    expect(calm(away.spec)!.box).toEqual(calm(first)!.box);

    // Stable on the next pass; a page the board never held stays off as well.
    expect(reconcileDesignBoard(away.spec, listing(), hidden).changed).toBe(false);
    const fresh = reconcileDesignBoard(
      first,
      listing(),
      new Set(["chat-2/artifacts/checkout_flow/pay.html"])
    );
    expect(fresh.missing).toEqual([]);
    expect(pagesOf(fresh.spec.elements)).toHaveLength(4);

    const back = reconcileDesignBoard(away.spec, listing());
    expect(back.added).toEqual(["chat-1/artifacts/landing-page/b-bold.html"]);
    const bold = pagesOf(back.spec.elements).find((p) => p.title === "B · Bold")!;
    expect(bold.box.y).toBe(calm(first)!.box.y);
  });
});
