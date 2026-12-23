import { describe, expect, it } from "vitest";

import type { HubModel } from "./hub-library.js";
import { searchRows } from "./search-rows.js";

const model = (repo: string, over: Partial<HubModel> = {}): HubModel => ({
  repo,
  baseModel: "finch-ai/Finch-4B",
  downloads: 100,
  likes: 3,
  gated: false,
  images: false,
  ...over
});

describe("searchRows", () => {
  it("shows a model once, with everyone who packed it", () => {
    const rows = searchRows(
      [
        model("acme/Finch-4B-GGUF", { downloads: 900, updatedAt: "2026-11-02T08:00:00.000Z" }),
        model("acme/Finch-4B-wild-GGUF"),
        model("birds/finch-4b-gguf", { gated: true })
      ],
      { budgetMiB: 12_000 }
    );
    expect(rows.map(({ repo, maker }) => [repo, maker])).toEqual([
      ["acme/Finch-4B-GGUF", "finch-ai"],
      ["acme/Finch-4B-wild-GGUF", "acme"]
    ]);
    expect(rows[0]!.packings).toEqual([
      {
        repo: "acme/Finch-4B-GGUF",
        packer: "acme",
        downloads: 900,
        likes: 3,
        gated: false,
        updatedAt: "2026-11-02T08:00:00.000Z"
      },
      { repo: "birds/finch-4b-gguf", packer: "birds", downloads: 100, likes: 3, gated: true }
    ]);
  });

  it("leads with the repository that was asked for", () => {
    const models = [model("acme/Finch-4B-GGUF"), model("birds/Finch-4B-GGUF")];
    expect(searchRows(models, { budgetMiB: 12_000 }, "birds/finch-4b-gguf")[0]!.repo).toBe(
      "birds/Finch-4B-GGUF"
    );
  });

  it("knows a listed model by its name where a packing names no base", () => {
    const repos = ["acme/Qwen3.6-35B-A3B-GGUF", "birds/qwen3.6-35b-a3b-gguf"];
    const rows = searchRows(
      repos.map((repo) => model(repo, { baseModel: repo })),
      { budgetMiB: 48_000 }
    );
    expect(rows.map(({ packings }) => packings.map(({ packer }) => packer))).toEqual([
      ["acme", "birds"]
    ]);
    // The files may be tagged as text only.
    expect(rows[0]!.images).toBe(true);
  });

  it("reads what a model can do from the template in its file", () => {
    const [row] = searchRows(
      [
        model("acme/Finch-4B-GGUF", {
          chatTemplate: "{{ tools }}{% if enable_thinking %}{% endif %}",
          architecture: "finch",
          contextTokens: 131_072,
          createdAt: "2026-10-01T00:00:00.000Z"
        })
      ],
      { budgetMiB: 12_000 }
    );
    expect(row).toMatchObject({
      tools: true,
      thinking: true,
      architecture: "finch",
      contextTokens: 131_072,
      releasedAt: "2026-10-01T00:00:00.000Z"
    });
    expect(row).not.toHaveProperty("description");
  });

  it("describes a model the public list knows, but not one made from it", () => {
    const qwen = { baseModel: "Qwen/Qwen3.6-35B-A3B" };
    const [plain, altered] = searchRows(
      [model("acme/Qwen3.6-35B-A3B-GGUF", qwen), model("acme/Qwen3.6-35B-A3B-wild-GGUF", qwen)],
      { budgetMiB: 48_000 }
    );
    expect(plain).toMatchObject({ maker: "Qwen", tools: true, thinking: true });
    expect(plain!.parameters).toBeGreaterThan(30e9);
    expect(altered).toMatchObject({ maker: "acme", tools: false });
  });

  it("judges by the number of weights and stays silent where that leaves it open", () => {
    const fit = (weights?: number) =>
      searchRows([model("acme/Finch-4B-GGUF", weights ? { weights } : {})], {
        budgetMiB: 10_000
      })[0]!.fit;
    expect([fit(4e9), fit(30e9), fit(400e9), fit()]).toEqual([
      "fits",
      undefined,
      "tooLarge",
      undefined
    ]);
  });

  it("leaves it open where a mixture could use the memory beside a graphics card", () => {
    const rows = [model("acme/Finch-4B-GGUF", { weights: 100e9 })];
    expect(searchRows(rows, { budgetMiB: 16_000 })[0]!.fit).toBe("tooLarge");
    expect(searchRows(rows, { budgetMiB: 16_000, expertRoomMiB: 48_000 })[0]!.fit).toBeUndefined();
  });
});
