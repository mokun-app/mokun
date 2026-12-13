import { describe, expect, it, vi } from "vitest";

import { noticeMcpOAuth } from "./mcp-oauth-notice.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

function fakeContext(calling: string[]) {
  const stores = { s1: { applyNotice: vi.fn() }, s2: { applyNotice: vi.fn() } };
  const ctx = {
    mcpStacks: { conversationsCalling: () => calling },
    sessionHost: {
      get: (id: "s1" | "s2") => ({ store: stores[id] }),
      focused: { store: stores.s1 }
    }
  } as unknown as GuiRuntimeContext;
  return { ctx, stores };
}

describe("noticeMcpOAuth", () => {
  it("tells the chat whose tool call is waiting on the server", () => {
    const { ctx, stores } = fakeContext(["s2"]);
    noticeMcpOAuth(ctx, "notion", { kind: "callback_port_busy", port: 53682 });
    expect(stores.s2.applyNotice).toHaveBeenCalledWith("mcp_callback_port_busy", {
      server: "notion",
      port: 53682
    });
    expect(stores.s1.applyNotice).not.toHaveBeenCalled();
  });

  it("falls back to the chat in front when no call is in flight", () => {
    const { ctx, stores } = fakeContext([]);
    noticeMcpOAuth(ctx, "notion", { kind: "callback_port_busy", port: 53682 });
    expect(stores.s1.applyNotice).toHaveBeenCalledTimes(1);
  });
});
