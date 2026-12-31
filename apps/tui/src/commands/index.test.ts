import { describe, expect, it } from "vitest";

import { testHost } from "../test-support/host.js";
import { createCompletion } from "../ui/complete.js";
import { commands, namesOf, palette, paletteEntry } from "./index.js";

describe("the palette", () => {
  it("heads the rows as the runtime groups them and says what a skill is for", () => {
    const host = testHost();
    const run = () => {};
    const skill = {
      id: "tides",
      label: "tides",
      source: "skill",
      group: "skills",
      detail: "Read tide tables"
    };
    const action = { id: "goal", label: "Goal", category: "Session", group: "recent" };
    palette(
      host.app,
      [action, skill].map((entry) => ({ ...paletteEntry(entry), run }))
    );
    const rows = host.top().options.items.map((item) => [item.section, item.label, item.hint]);
    expect(rows.slice(-2)).toEqual([
      ["Recently used", "/goal", "Goal"],
      ["Skills", "/tides", "Read tide tables"]
    ]);
    expect(rows[0]![0]).toBe("Built in");
    expect(rows.map((row) => row[1])).toContain("/new · /clear");
  });
});

describe("a second name", () => {
  it("is offered in slash completion", async () => {
    const completion = createCompletion({
      commands: () =>
        commands().flatMap((entry) =>
          namesOf(entry).map((name) => ({ name, description: entry.description }))
        ),
      files: async () => []
    });
    const offered = async (typed: string) =>
      (
        await completion.getSuggestions([typed], 0, typed.length, {
          signal: new AbortController().signal
        })
      )?.items.map((item) => item.value);
    expect(await offered("/clea")).toContain("clear");
    expect(await offered("/res")).toContain("resume");
    expect(await offered("/cos")).toContain("cost");
  });
});
