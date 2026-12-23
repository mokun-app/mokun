import { describe, expect, it, vi } from "vitest";

import type { RatedModel } from "../models/model-ratings.js";
import type { Machine } from "./choose-version.js";
import type { GgufFile } from "./gguf-files.js";
import { HubError } from "./hub-library.js";
import type { MemoryLine } from "./memory-plan.js";
import { ModelAdvisor } from "./recommend-model.js";

const GIB = 1024 ** 3;
/** Reads 180 GiB a second and gives a model 48 GiB. */
const LAPTOP: Machine = { budgetMiB: 48 * 1024, memorySpeed: 180 * GIB };

interface Bird {
  name: string;
  /** GiB per version. */
  versions: Record<string, number>;
  /** Part of the weights read for one token. */
  read?: number;
  /** GiB a conversation takes per 16k tokens. */
  talk?: number;
  parameters?: number;
}

function advisor(birds: Bird[]) {
  const birdOf = (repo: string) => birds.find(({ name }) => repo.includes(name))!;
  const measured: string[] = [];
  const advice = new ModelAdvisor({
    rated: () =>
      birds.map(({ name, parameters }, index): RatedModel => ({
        id: name,
        name,
        repo: `acme/${name}`,
        strength: -index,
        tests: 3,
        images: false,
        ...(parameters ? { parameters } : {})
      })),
    find: (repo) =>
      Promise.resolve({
        repo: `${repo}-GGUF`,
        baseModel: repo,
        downloads: 1,
        likes: 0,
        gated: false,
        images: false
      }),
    repository: (repo) => {
      const { name, versions } = birdOf(repo);
      const files = Object.entries(versions).map(([label, size]): GgufFile => ({
        path: `${name}-${label}.gguf`,
        size: size * GIB
      }));
      return Promise.resolve({ repo, commit: "c0ffee", gated: false, files });
    },
    glance: (repo) => Promise.resolve({ mixture: (birdOf(repo).read ?? 1) < 1, table: false }),
    measure: (repo, _commit, version) => {
      const { read = 1, talk = 0.5 } = birdOf(repo);
      const modelMiB = version.size / 1024 ** 2;
      const need = (steps: number) => ({
        modelMiB,
        contextMiB: talk * steps * 1024,
        computeMiB: 0
      });
      const line: MemoryLine = {
        shortTokens: 16_384,
        short: need(1),
        longTokens: 131_072,
        long: need(8),
        tableMiB: 0,
        readMiB: modelMiB * read,
        ...(read < 1 ? { experts: { allMiB: modelMiB * 0.9, readMiB: modelMiB * read } } : {})
      };
      measured.push(`${repo}:${version.label}`);
      const header = { architecture: "quill", baseModels: [], contextTokens: 262_144 };
      return Promise.resolve({ header, line });
    }
  });
  return { advice, measured };
}

const picked = (suggestion?: { repo: string; version: { label: string } }) =>
  suggestion && `${suggestion.repo}:${suggestion.version.label}`;

describe("the suggested model", () => {
  it("is the strongest one that answers quickly, not the strongest that fits", async () => {
    const { advice } = advisor([
      { name: "Osprey", versions: { Q4_K_M: 300 } },
      { name: "Heron", versions: { Q4_K_M: 17 } },
      { name: "Finch", versions: { Q4_K_M: 22, Q6_K: 28, Q8_0: 36 }, read: 0.1 },
      ...["Wren", "Robin", "Gull"].map((name) => ({ name, versions: { Q4_K_M: 5 } }))
    ]);
    const best = await advice.best(LAPTOP);
    expect(picked(best)).toBe("acme/Finch-GGUF:Q6_K");
    expect(best).toMatchObject({ quick: true, downloadBytes: 28 * GIB, commit: "c0ffee" });
  });

  it("gives up some exactness before the conversation gets short", async () => {
    const { advice } = advisor([
      { name: "Finch", versions: { Q3_K: 20, Q4_K_M: 30, Q6_K: 44 }, read: 0.1, talk: 2 }
    ]);
    const best = await advice.best(LAPTOP);
    expect(picked(best)).toBe("acme/Finch-GGUF:Q4_K_M");
    expect(best!.plan.contextTokens).toBeGreaterThan(100_000);
  });

  it("is a slow one when nothing quick fits, and none when only weak models would", async () => {
    const { advice } = advisor([
      { name: "Osprey", versions: { Q4_K_M: 300 } },
      { name: "Heron", versions: { Q4_K_M: 17 } },
      { name: "Finch", versions: { Q4_K_M: 2 } },
      { name: "Wren", versions: { Q4_K_M: 1 } }
    ]);
    expect(picked(await advice.best(LAPTOP))).toBe("acme/Heron-GGUF:Q4_K_M");
    expect(await advice.best({ budgetMiB: 6 * 1024, memorySpeed: 60 * GIB })).toBeUndefined();
  });

  it("puts a mixture's experts beside a graphics card, and nothing else", async () => {
    const pc: Machine = {
      budgetMiB: 16 * 1024,
      expertRoomMiB: 48 * 1024,
      memorySpeed: 60 * GIB
    };
    const { advice } = advisor([
      { name: "Heron", versions: { Q4_K_M: 22 } },
      { name: "Finch", versions: { Q4_K_M: 22 }, read: 0.1 },
      ...["Wren", "Robin"].map((name) => ({ name, versions: { Q4_K_M: 5 } }))
    ]);
    const best = await advice.best(pc);
    expect(picked(best)).toBe("acme/Finch-GGUF:Q4_K_M");
    expect(best!.plan.budgetMiB).toBeGreaterThan(pc.budgetMiB);
    expect(best!.tokensPerSecond).toBeUndefined();
  });

  it("comes with a smaller download from another model", async () => {
    const { advice } = advisor([
      { name: "Finch", versions: { Q4_K_M: 22, Q6_K: 28 }, read: 0.1 },
      { name: "Heron", versions: { Q4_K_M: 17 }, read: 0.1 },
      { name: "Wren", versions: { Q4_K_M: 5, Q6_K: 8 } },
      { name: "Robin", versions: { Q4_K_M: 5 } },
      { name: "Gull", versions: { Q4_K_M: 5 } }
    ]);
    const best = await advice.best(LAPTOP);
    const smaller = await advice.smaller(best!, LAPTOP);
    expect(picked(best)).toBe("acme/Finch-GGUF:Q6_K");
    expect(picked(smaller)).toBe("acme/Wren-GGUF:Q6_K");
  });

  it("asks nothing about models whose size rules them out", async () => {
    const { advice, measured } = advisor([
      { name: "Osprey", versions: { Q4_K_M: 300 }, parameters: 600e9 },
      { name: "Finch", versions: { Q4_K_M: 5 }, parameters: 9e9 },
      { name: "Wren", versions: { Q4_K_M: 5 } }
    ]);
    await advice.best(LAPTOP);
    expect(measured.length).toBeGreaterThan(0);
    expect(measured.some((name) => name.includes("Osprey"))).toBe(false);
  });

  it("says when the hub cannot be reached instead of finding nothing", async () => {
    const find = vi.fn().mockRejectedValue(new HubError("unreachable", "offline"));
    const rated = () => [
      { id: "a", name: "A", repo: "acme/A", strength: 1, tests: 1, images: false }
    ];
    await expect(new ModelAdvisor({ rated, find }).best(LAPTOP)).rejects.toThrow("offline");
  });
});
