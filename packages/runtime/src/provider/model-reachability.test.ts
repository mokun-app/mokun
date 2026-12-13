import { describe, expect, it, vi } from "vitest";

import { checkModelReachable } from "./model-reachability.js";

describe("checkModelReachable", () => {
  it("has no endpoint to reach without a base URL", async () => {
    const fetchImpl = vi.fn();
    expect(
      await checkModelReachable({ baseUrl: "  " }, fetchImpl as unknown as typeof fetch)
    ).toEqual({
      ok: false,
      code: "model_no_endpoint"
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("counts any HTTP answer as reachable, an error status included", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 401 }));
    expect(
      await checkModelReachable(
        { baseUrl: "http://localhost:1234/v1" },
        fetchImpl as unknown as typeof fetch
      )
    ).toEqual({
      ok: true
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      "http://localhost:1234/v1",
      expect.objectContaining({ method: "HEAD" })
    );
  });

  it("is unreachable when the connection fails", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(
      await checkModelReachable(
        { baseUrl: "http://localhost:9/v1" },
        fetchImpl as unknown as typeof fetch
      )
    ).toEqual({
      ok: false,
      code: "model_unreachable"
    });
  });
});
