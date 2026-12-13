import { describe, expect, it } from "vitest";

import { noteBlockingSection, takeHeaviestBlockingSection } from "./blocking-sections.js";

describe("blocking sections", () => {
  it("names the label with the largest summed time and clears the window", () => {
    takeHeaviestBlockingSection();
    noteBlockingSection("a", 5);
    noteBlockingSection("b", 40);
    noteBlockingSection("c", 12);
    expect(takeHeaviestBlockingSection()).toEqual({ label: "b", ms: 40, count: 1 });
    expect(takeHeaviestBlockingSection()).toBeNull();
  });

  it("sums many short sections of one label above one longer section", () => {
    takeHeaviestBlockingSection();
    for (let i = 0; i < 100; i += 1) noteBlockingSection("sqlite.knowledge", 0.5);
    noteBlockingSection("switch.total", 30);
    expect(takeHeaviestBlockingSection()).toEqual({
      label: "sqlite.knowledge",
      ms: 50,
      count: 100
    });
  });
});
