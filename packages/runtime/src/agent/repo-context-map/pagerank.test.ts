import { describe, expect, it, vi } from "vitest";
import { CooperativeSlice } from "../../utils/cooperative-slice.js";
import { computePageRank, computePageRankCooperatively } from "./pagerank.js";

interface Edge {
  from: string;
  to: string;
  weight: number;
}

/** Plain dense power iteration; a node without outgoing weight hands its rank to every node. */
function referenceRanks(
  nodes: string[],
  edges: Edge[],
  personalization: Record<string, number> | undefined,
  damping = 0.85
): Record<string, number> {
  const total = personalization ? Object.values(personalization).reduce((a, b) => a + b, 0) : 0;
  const teleport = (node: string): number =>
    personalization && total > 0 ? (personalization[node] ?? 0) / total : 1 / nodes.length;

  let ranks = Object.fromEntries(nodes.map((n) => [n, 1 / nodes.length]));
  for (let iteration = 0; iteration < 60; iteration++) {
    const next = Object.fromEntries(nodes.map((n) => [n, 0]));
    for (const node of nodes) {
      const outs = edges.filter((e) => e.from === node);
      const outWeight = outs.reduce((sum, e) => sum + e.weight, 0);
      if (outWeight <= 0) {
        for (const target of nodes) next[target]! += ranks[node]! / nodes.length;
        continue;
      }
      for (const out of outs) next[out.to]! += ranks[node]! * (out.weight / outWeight);
    }
    let delta = 0;
    const updated: Record<string, number> = {};
    for (const node of nodes) {
      updated[node] = damping * next[node]! + (1 - damping) * teleport(node);
      delta += Math.abs(updated[node]! - ranks[node]!);
    }
    ranks = updated;
    if (delta < 1e-7) break;
  }
  return ranks;
}

const NODES = [
  "src/app.ts",
  "src/router.ts",
  "src/store.ts",
  "src/ui/menu.ts",
  "src/ui/panel.ts",
  "src/types.d.ts",
  "docs/notes.ts",
  "scripts/seed.ts",
  "scripts/dump.ts"
];

const EDGES: Edge[] = [
  { from: "src/app.ts", to: "src/router.ts", weight: 3 },
  { from: "src/app.ts", to: "src/store.ts", weight: 1.5 },
  { from: "src/router.ts", to: "src/ui/menu.ts", weight: 2 },
  { from: "src/router.ts", to: "src/types.d.ts", weight: 1 },
  { from: "src/ui/menu.ts", to: "src/ui/panel.ts", weight: 4 },
  { from: "src/ui/panel.ts", to: "src/store.ts", weight: 1 },
  { from: "scripts/seed.ts", to: "src/store.ts", weight: 0 },
  { from: "ghost.ts", to: "src/app.ts", weight: 5 }
];

describe("computePageRank", () => {
  it("matches a plain power iteration on a graph with several dangling nodes", () => {
    // store, types.d, notes, dump and seed (zero weight) have no usable outgoing edge.
    const ranks = computePageRank(NODES, EDGES);
    const expected = referenceRanks(NODES, EDGES, undefined);
    for (const node of NODES) expect(ranks[node]!).toBeCloseTo(expected[node]!, 12);
    expect(Object.values(ranks).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });

  it("matches the plain iteration under personalization", () => {
    const seeds = { "src/ui/panel.ts": 3, "docs/notes.ts": 1 };
    const ranks = computePageRank(NODES, EDGES, seeds);
    const expected = referenceRanks(NODES, EDGES, seeds);
    for (const node of NODES) expect(Math.abs(ranks[node]! - expected[node]!)).toBeLessThan(1e-12);
  });

  it("returns no ranks for an empty graph", () => {
    expect(computePageRank([], [])).toEqual({});
  });

  it("gives the cooperative variant the same ranks and yields between iterations", async () => {
    const seeds = { "src/app.ts": 2 };
    const slice = new CooperativeSlice();
    const yielded = vi.spyOn(slice, "yield");
    const ranks = await computePageRankCooperatively(NODES, EDGES, seeds, slice);
    expect(ranks).toEqual(computePageRank(NODES, EDGES, seeds));
    expect(yielded.mock.calls.length).toBeGreaterThan(3);
  });
});
