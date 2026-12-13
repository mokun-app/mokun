import { describe, expect, it } from "vitest";

import { figTree, nearestSelfOrAncestor, pageOf } from "./fig-nodes.js";

const guid = (localID: number) => ({ sessionID: 0, localID });

describe("figTree", () => {
  it("collects a wide parent's children in canvas order without quadratic copying", () => {
    const count = 60_000;
    const nodes = [{ guid: guid(1), type: "DOCUMENT" }];
    for (let i = 0; i < count; i += 1) {
      nodes.push({
        guid: guid(i + 2),
        type: "FRAME",
        parentIndex: { guid: guid(1), position: String.fromCharCode(33 + (i % 90)) + String(i) }
      } as never);
    }
    const started = Date.now();
    const tree = figTree({ nodeChanges: nodes });
    expect(Date.now() - started).toBeLessThan(2000);
    const children = tree.children.get("0:1")!;
    expect(children).toHaveLength(count);
    expect(tree.parentOf.get("0:2")).toBe("0:1");
  });
});

describe("pageOf", () => {
  const chain = (length: number, link: (i: number) => Record<string, unknown> | null) =>
    Array.from({ length }, (_, i) => ({
      guid: guid(i),
      type: i === 0 ? "CANVAS" : "FRAME",
      ...(link(i) ? { parentIndex: link(i) } : {})
    })) as never[];

  it("finds the page of every node of a deep chain in linear time", () => {
    const count = 40_000;
    const tree = figTree({
      nodeChanges: chain(count, (i) => (i ? { guid: guid(i - 1), position: "a" } : null))
    });
    const started = Date.now();
    const pages = tree.nodes.map((node) => pageOf(tree, node));
    expect(Date.now() - started).toBeLessThan(1500);
    expect(pages.every((page) => page === tree.nodes[0])).toBe(true);
  });

  it("answers null for a node on a parent cycle and for one with no page", () => {
    const tree = figTree({
      nodeChanges: [
        { guid: guid(1), type: "FRAME", parentIndex: { guid: guid(2), position: "a" } },
        { guid: guid(2), type: "FRAME", parentIndex: { guid: guid(1), position: "a" } },
        { guid: guid(3), type: "FRAME" }
      ]
    });
    expect(tree.nodes.map((node) => pageOf(tree, node))).toEqual([null, null, null]);
  });

  it("keeps separate answers per question on one tree", () => {
    const tree = figTree({
      nodeChanges: [
        { guid: guid(1), type: "CANVAS" },
        { guid: guid(2), type: "SYMBOL", parentIndex: { guid: guid(1), position: "a" } },
        { guid: guid(3), type: "FRAME", parentIndex: { guid: guid(2), position: "a" } }
      ]
    });
    const leaf = tree.nodes[2]!;
    expect(nearestSelfOrAncestor(tree, leaf, "component", (n) => n.type === "SYMBOL")).toBe(
      tree.nodes[1]
    );
    expect(pageOf(tree, leaf)).toBe(tree.nodes[0]);
  });
});
