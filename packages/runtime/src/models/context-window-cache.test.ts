import { describe, expect, it } from "vitest";

import { ContextWindowCache } from "./context-window-cache.js";
import type { FetchLike } from "./serving-metadata-probe.js";

const SERVER = "http://127.0.0.1:41234/v1";

/** An LM Studio-shaped native listing whose loaded model has `context` tokens, or a dead server. */
function serverWith(context: number | "down"): FetchLike {
  return async (url) => {
    if (context === "down") throw new Error("connection refused");
    const body = String(url).endsWith("/api/v1/models")
      ? {
          models: [{ key: "model-a", loaded_instances: [{ config: { context_length: context } }] }]
        }
      : { data: [{ id: "model-a" }] };
    return new Response(JSON.stringify(body), { status: 200 });
  };
}

describe("ContextWindowCache re-reads a reloaded server", () => {
  it("keeps the old window inside its TTL until the server is asked again", async () => {
    const cache = new ContextWindowCache();
    await cache.refresh(SERVER, "model-a", { fetchImpl: serverWith(8_192) });
    const reloaded = await cache.refresh(SERVER, "model-a", { fetchImpl: serverWith(32_768) });
    expect(reloaded?.contextTokens).toBe(8_192);
  });

  it("probes again after the server's address was invalidated", async () => {
    const cache = new ContextWindowCache();
    await cache.refresh(SERVER, "model-a", { fetchImpl: serverWith(8_192) });
    cache.invalidate(SERVER);
    expect(cache.get(SERVER, "model-a")).toBeUndefined();
    const reloaded = await cache.refresh(SERVER, "model-a", { fetchImpl: serverWith(32_768) });
    expect(reloaded?.contextTokens).toBe(32_768);
  });

  it("forgets a window the stopped server can no longer vouch for on a forced probe", async () => {
    const cache = new ContextWindowCache();
    await cache.refresh(SERVER, "model-a", { fetchImpl: serverWith(8_192) });
    await cache.refresh(SERVER, "model-a", { fetchImpl: serverWith("down"), force: true });
    expect(cache.get(SERVER, "model-a")).toBeUndefined();
  });
});
