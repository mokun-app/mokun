import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { ModelSuggestion } from "./recommend-model.js";
import { SuggestionDesk, type SuggestionState } from "./suggestion-desk.js";

const suggestion = (repo: string) => ({ repo }) as unknown as ModelSuggestion;
const BEST = suggestion("acme/Finch-30B-GGUF");
const SMALLER = suggestion("acme/Wren-8B-GGUF");

function world(file = path.join(makeTempDirSync("mokun-desk-"), "suggested.json")) {
  const best = vi.fn().mockResolvedValue(BEST);
  const smaller = vi.fn().mockResolvedValue(SMALLER);
  let now = 1_000;
  const open = (budgetMiB = 48_000) =>
    new SuggestionDesk({
      machine: () => Promise.resolve({ budgetMiB }),
      advisor: () => ({ best, smaller }),
      refresh: () => Promise.resolve(),
      file,
      now: () => now
    });
  return { best, smaller, open, file, later: (ms: number) => (now += ms) };
}

function complete(desk: SuggestionDesk): Promise<SuggestionState> {
  return new Promise((resolve) => {
    desk.onChange((state) => {
      if (state.phase === "failed" || (state.phase === "ready" && state.complete)) resolve(state);
    });
    desk.look();
  });
}

describe("SuggestionDesk", () => {
  it("shows the best model before the smaller one is found, and looks once", async () => {
    const { best, open } = world();
    const desk = open();
    const seen: SuggestionState[] = [];
    desk.onChange((state) => seen.push(state));
    desk.look();
    expect(desk.known()).toEqual({ phase: "looking" });
    await complete(desk);
    expect(seen).toEqual([
      { phase: "ready", complete: false, best: BEST },
      { phase: "ready", complete: true, best: BEST, smaller: SMALLER }
    ]);
    expect(best).toHaveBeenCalledTimes(1);
  });

  it("keeps the answer over a restart, for this computer and for a day", async () => {
    const { best, open, file, later } = world();
    await complete(open());
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));
    expect(await complete(open())).toMatchObject({ best: BEST, smaller: SMALLER });
    expect(best).toHaveBeenCalledTimes(1);
    await complete(open(16_000));
    expect(best).toHaveBeenCalledTimes(2);
    later(25 * 60 * 60_000);
    await complete(open(16_000));
    expect(best).toHaveBeenCalledTimes(3);
  });

  it("says that nothing good fits", async () => {
    const { best, smaller, open } = world();
    best.mockResolvedValue(undefined);
    expect(await complete(open())).toEqual({ phase: "ready", complete: true });
    expect(smaller).not.toHaveBeenCalled();
  });

  it("tries again after a failure, but only when asked to look", async () => {
    const { best, open } = world();
    best.mockRejectedValueOnce(new Error("offline"));
    const desk = open();
    expect(await complete(desk)).toEqual({ phase: "failed" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(desk.known()).toEqual({ phase: "failed" });
    expect(best).toHaveBeenCalledTimes(1);
    expect(await complete(desk)).toMatchObject({ phase: "ready", best: BEST });
  });

  it("looks anew when the kept answer is damaged", async () => {
    const { best, open, file } = world();
    writeFileSync(file, "{");
    expect(await complete(open())).toMatchObject({ phase: "ready", best: BEST });
    expect(best).toHaveBeenCalledTimes(1);
  });
});
