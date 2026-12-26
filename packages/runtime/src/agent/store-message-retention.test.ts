import { describe, expect, it } from "vitest";
import { capMessages } from "./store-message-retention.js";
import type { StoreMessage } from "../contracts/store-message.js";

function msg(order: number): StoreMessage {
  return {
    id: `m-${order}`,
    order,
    role: "user",
    text: `turn ${order}`,
    createdAt: order
  };
}

describe("store-message-retention", () => {
  it("keeps full fidelity — no hard message-count ceiling", () => {
    const messages = Array.from({ length: 520 }, (_, i) => msg(i + 1));
    expect(capMessages(messages)).toHaveLength(520);
    expect(capMessages(messages).map((m) => m.order)).toEqual(messages.map((m) => m.order));
  });
});
