import { describe, expect, it } from "vitest";

import { countGroups, groupRuns, type RunNode, type StackedPart } from "./deck-group-runs.js";

const part = (index: number): RunNode => ({ part: index });
const group = (id: number, ...members: RunNode[]): RunNode => ({ group: id, members });

describe("groupRuns", () => {
  it("groups a card with the parts the DOM nests inside it when they are one run", () => {
    const stack: StackedPart[] = [
      {},
      { id: 7 },
      { parent: 7 },
      { parent: 7 },
      {},
      { id: 8 },
      { parent: 8 }
    ];
    expect(groupRuns(stack)).toEqual([
      part(0),
      group(7, part(1), part(2), part(3)),
      part(4),
      group(8, part(5), part(6))
    ]);
  });

  it("leaves a card loose when another part interleaves with its members", () => {
    const stack: StackedPart[] = [{ id: 1 }, { parent: 1 }, {}, { parent: 1 }];
    expect(groupRuns(stack)).toEqual([part(0), part(1), part(2), part(3)]);
  });

  it("leaves a card loose when a member paints before the card itself", () => {
    const stack: StackedPart[] = [{ parent: 1 }, { id: 1 }, { parent: 1 }];
    expect(groupRuns(stack)).toEqual([part(0), part(1), part(2)]);
  });

  it("does not make a group of a card nothing is nested in", () => {
    expect(groupRuns([{ id: 1 }, {}, { id: 2 }])).toEqual([part(0), part(1), part(2)]);
  });

  it("nests the group of a card inside the group of the panel around it", () => {
    const stack: StackedPart[] = [
      { id: 1 },
      { parent: 1 },
      { id: 2, parent: 1 },
      { parent: 2 },
      { parent: 2 },
      { parent: 1 }
    ];
    expect(groupRuns(stack)).toEqual([
      group(1, part(0), part(1), group(2, part(2), part(3), part(4)), part(5))
    ]);
  });

  it("still groups a nested card that is contiguous inside a panel that is not", () => {
    const stack: StackedPart[] = [
      { id: 1 },
      { id: 2, parent: 1 },
      { parent: 2 },
      {},
      { parent: 1 }
    ];
    const tree = groupRuns(stack);
    expect(tree).toEqual([part(0), group(2, part(1), part(2)), part(3), part(4)]);
    expect(countGroups(tree)).toBe(1);
  });

  it("counts a part of a card nested in a card toward both runs", () => {
    const stack: StackedPart[] = [{ id: 1 }, { id: 2, parent: 1 }, { parent: 2 }, { parent: 1 }];
    expect(groupRuns(stack)).toEqual([group(1, part(0), group(2, part(1), part(2)), part(3))]);
  });

  it("ignores a parent that is not in the stack and survives a parent cycle", () => {
    expect(groupRuns([{ parent: 9 }, { id: 1 }, { parent: 1 }])).toEqual([
      part(0),
      group(1, part(1), part(2))
    ]);
    const cyclic: StackedPart[] = [{ id: 1, parent: 2 }, { id: 2, parent: 1 }, { parent: 2 }];
    expect(() => groupRuns(cyclic)).not.toThrow();
  });

  describe("with loose parts (placeholders)", () => {
    it("groups a card's other parts and leaves the placeholder above the group", () => {
      const stack: StackedPart[] = [{ id: 1 }, { parent: 1 }, { parent: 1, loose: true }];
      expect(groupRuns(stack)).toEqual([group(1, part(0), part(1)), part(2)]);
    });

    it("leaves the placeholder below the group when it paints before the card", () => {
      const stack: StackedPart[] = [{ parent: 1, loose: true }, { id: 1 }, { parent: 1 }];
      expect(groupRuns(stack)).toEqual([part(0), group(1, part(1), part(2))]);
    });

    it("splits a card at a placeholder in the middle into the runs on either side", () => {
      const stack: StackedPart[] = [
        { id: 1 },
        { parent: 1 },
        { parent: 1, loose: true },
        { parent: 1 },
        { parent: 1 }
      ];
      expect(groupRuns(stack)).toEqual([
        group(1, part(0), part(1)),
        part(2),
        group(1, part(3), part(4))
      ]);
    });

    it("makes no group of a run of one part", () => {
      const stack: StackedPart[] = [{ id: 1 }, { parent: 1, loose: true }, { parent: 1 }];
      expect(groupRuns(stack)).toEqual([part(0), part(1), part(2)]);
    });

    it("still leaves a card loose when a part that is not in it interleaves with its members", () => {
      const stack: StackedPart[] = [{ id: 1 }, { parent: 1 }, { loose: true }, { parent: 1 }];
      expect(groupRuns(stack)).toEqual([part(0), part(1), part(2), part(3)]);
      const other: StackedPart[] = [
        { id: 1 },
        { parent: 1 },
        { parent: 9, loose: true },
        { parent: 1 }
      ];
      expect(groupRuns(other)).toEqual([part(0), part(1), part(2), part(3)]);
    });

    it("splits the panel and the card inside it at a placeholder of the inner card", () => {
      const stack: StackedPart[] = [
        { id: 1 },
        { parent: 1 },
        { id: 2, parent: 1 },
        { parent: 2 },
        { parent: 2, loose: true },
        { parent: 2 },
        { parent: 1 }
      ];
      expect(groupRuns(stack)).toEqual([
        group(1, part(0), part(1), group(2, part(2), part(3))),
        part(4),
        group(1, part(5), part(6))
      ]);
    });

    it("writes one group where two cards' runs cover the same parts", () => {
      const stack: StackedPart[] = [
        { id: 1 },
        { parent: 1, loose: true },
        { id: 2, parent: 1 },
        { parent: 2 }
      ];
      expect(groupRuns(stack)).toEqual([part(0), part(1), group(1, part(2), part(3))]);
      expect(countGroups(groupRuns(stack))).toBe(1);
    });
  });

  it("returns nothing for an empty stack", () => {
    expect(groupRuns([])).toEqual([]);
  });
});
