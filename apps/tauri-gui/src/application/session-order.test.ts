import { describe, expect, it } from "vitest";
import contract from "../../../../contracts/session-list-order.json" with { type: "json" };
import { placedInOrder } from "./session-order.js";

describe("placedInOrder", () => {
  const byId = new Map(contract.rows.map((row) => [row.id, row]));
  const ordered = contract.expected.map((id) => byId.get(id)!);

  it("puts each row of the contract back where the runtime's order has it", () => {
    for (const row of ordered) {
      const others = ordered.filter((other) => other !== row);
      expect(
        placedInOrder(others, row).map((each) => each.id),
        row.id
      ).toEqual(contract.expected);
    }
  });
});
