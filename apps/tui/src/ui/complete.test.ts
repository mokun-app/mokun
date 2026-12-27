import { describe, expect, it } from "vitest";

import { createCompletion } from "./complete.js";

const provider = createCompletion({
  commands: () => [
    { name: "model", description: "Pick the model" },
    { name: "mode", description: "Approval mode" },
    { name: "diff", description: "Changes" }
  ],
  files: async (query) => (query === "rea" ? ["README.md"] : [])
});
const signal = new AbortController().signal;
const ask = (line: string) => provider.getSuggestions([line], 0, line.length, { signal });

describe("completion", () => {
  it("offers commands that start with the typed letters first", async () => {
    expect((await ask("/mod"))?.items.map((item) => item.value)).toEqual(["model", "mode"]);
  });

  it("offers files after @ and replaces only that token", async () => {
    const found = await ask("look at @rea");
    expect(found?.prefix).toBe("@rea");
    const applied = provider.applyCompletion(
      ["look at @rea"],
      0,
      12,
      found!.items[0]!,
      found!.prefix
    );
    expect(applied.lines).toEqual(["look at @README.md "]);
  });

  it("stays quiet in ordinary text", async () => {
    expect(await ask("no slash here")).toBeNull();
  });
});
