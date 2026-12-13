import { describe, expect, it } from "vitest";
import { readDesignPack, matchingDesignSystems } from "./design-catalog.js";
import { groupDesignSystems } from "./design-system-groups.js";

const system = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  title: id,
  category: "",
  summary: "",
  swatches: [],
  ...extra
});

describe("groupDesignSystems", () => {
  it("lists imports, then the pack's systems with each category together", () => {
    const { designSystems } = readDesignPack({
      designSystems: [
        system("swiss", { category: "Editorial" }),
        system("mono", { category: "Minimal" }),
        system("paper", { category: "Editorial" }),
        system("mine", { imported: true, category: "Ours" })
      ]
    });
    const sections = groupDesignSystems(designSystems);
    expect(sections.map((section) => [section.id, section.count])).toEqual([
      ["yours", 1],
      ["style", 3]
    ]);
    // One list per section; a category's systems sit together.
    expect(sections[1]!.systems.map((s) => s.id)).toEqual(["swiss", "paper", "mono"]);
    expect(sections[0]!.systems).toEqual([designSystems[3]]);
  });

  it("is one section for a pack without imports", () => {
    const { designSystems } = readDesignPack({
      designSystems: [system("a", { category: "X" }), system("b", { category: "Y" })]
    });
    const sections = groupDesignSystems(designSystems);
    expect(sections.map((section) => section.id)).toEqual(["style"]);
    expect(sections[0]!.systems.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("finds a system by its category too", () => {
    const { designSystems } = readDesignPack({
      designSystems: [system("acme", { category: "Fintech" }), system("b")]
    });
    expect(matchingDesignSystems(designSystems, "fintech").map((s) => s.id)).toEqual(["acme"]);
  });
});
