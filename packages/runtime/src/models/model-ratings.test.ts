import { describe, expect, it } from "vitest";

import { ratedOpenModels, strengths } from "./model-ratings.js";

type Row = Record<string, unknown>;

const row = (benchmarks: Row[], more: Row = {}): Row => ({
  open_weights: true,
  tool_call: true,
  weights: [{ url: `https://huggingface.co/acme/${String(more.name ?? "Model")}` }],
  benchmarks,
  ...more
});
const order = (rows: Map<string, Row>) =>
  [...strengths(rows)].sort(([, a], [, b]) => b.strength - a.strength).map(([id]) => id);

describe("strength of models from public tests", () => {
  it("compares models only in tests both took, so an easy test lifts nobody", () => {
    const rows = new Map([
      // 90 in the easy test, where the best has 99; 40 in the hard one is the best there.
      ["finch", row([{ name: "Easy", score: 90 }])],
      [
        "heron",
        row([
          { name: "Easy", score: 99 },
          { name: "Hard", score: 20 }
        ])
      ],
      ["osprey", row([{ name: "Hard", score: 40 }])]
    ]);
    expect(order(rows)).toEqual(["osprey", "heron", "finch"]);
  });

  it("keeps versions of a test apart and takes a model's best result", () => {
    const rows = new Map([
      ["finch", row([{ name: "Agent", version: "2", score: 80 }])],
      ["heron", row([{ name: "Agent", version: "3", score: 30 }])],
      [
        "osprey",
        row([
          { name: "agent", version: "v3", score: 10 },
          { name: "Agent", version: "3", score: 35 }
        ])
      ]
    ]);
    expect(order(rows)).toEqual(["osprey", "heron"]);
  });

  it("trusts many results more than one", () => {
    const names = ["a", "b", "c", "d"];
    const rows = new Map([
      ["steady", row(names.map((name) => ({ name, score: 9 })))],
      ["weak", row(names.map((name) => ({ name, score: 1 })))],
      ["once", row([{ name: "e", score: 9 }])],
      ["weaker", row([{ name: "e", score: 1 }])]
    ]);
    expect(order(rows)).toEqual(["steady", "once", "weaker", "weak"]);
  });

  it("offers open models that can use tools, the same weights once", () => {
    const score = [{ name: "Agent", score: 5 }];
    const rows = new Map([
      ["lab/finch", row(score, { name: "Finch", modalities: { input: ["text", "image"] } })],
      ["host/finch-fast", row(score, { name: "Finch" })],
      ["lab/closed", row(score, { name: "Closed", open_weights: false })],
      ["lab/talker", row(score, { name: "Talker", tool_call: false })],
      ["lab/untested", row([], { name: "Untested" })]
    ]);
    expect(ratedOpenModels(rows)).toMatchObject([
      { id: "lab/finch", name: "Finch", repo: "acme/Finch", images: true, tests: 1 }
    ]);
  });

  it("finds rated models in the bundled list", () => {
    const models = ratedOpenModels();
    expect(models.length).toBeGreaterThan(50);
    expect(models.filter(({ parameters }) => parameters).length).toBeGreaterThan(50);
  });
});
