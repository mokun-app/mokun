import { describe, expect, it, vi } from "vitest";
import { routeChatLink } from "./chat-link-route.js";

describe("routeChatLink", () => {
  it("opens a dev-origin link in the pane and any other web link externally", async () => {
    const ask = vi.fn(async (url: string) => url.startsWith("http://localhost:5173"));
    expect(await routeChatLink("http://localhost:5173/app", ask)).toBe("pane");
    expect(await routeChatLink("https://example.com/", ask)).toBe("external");
  });

  it("never asks for non-web links and falls back to external when the ask fails", async () => {
    const ask = vi.fn(async () => true);
    expect(await routeChatLink("mailto:a@example.com", ask)).toBe("external");
    expect(ask).not.toHaveBeenCalled();
    const failing = vi.fn(async () => {
      throw new Error("down");
    });
    expect(await routeChatLink("http://localhost:1/", failing)).toBe("external");
  });
});
