import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { createRecentCommandsStore } from "./recent-commands.js";

describe("the recently used commands", () => {
  it("keeps the newest first, each once, across processes", () => {
    const dir = makeTempDirSync("mokun-recent-commands-");
    for (const id of ["plan", "review", "plan"]) createRecentCommandsStore(dir).note(id);
    expect(createRecentCommandsStore(dir).list()).toEqual(["plan", "review"]);
  });

  it("forgets the oldest past its bound", () => {
    const store = createRecentCommandsStore(makeTempDirSync("mokun-recent-commands-"));
    for (let index = 0; index < 30; index += 1) store.note(`skill-${index}`);
    expect(store.list()).toHaveLength(20);
    expect(store.list()[0]).toBe("skill-29");
  });

  it("starts over from a file it cannot read", () => {
    const dir = makeTempDirSync("mokun-recent-commands-");
    writeFileSync(path.join(dir, "recent-commands.json"), "{");
    const store = createRecentCommandsStore(dir);
    expect(store.list()).toEqual([]);
    store.note("plan");
    expect(store.list()).toEqual(["plan"]);
  });
});
