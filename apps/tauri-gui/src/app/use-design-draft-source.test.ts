// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useDesignDraftSource } from "./use-design-draft-source.js";

const FRAME = "mokun-design://localhost/abc/artifacts/a/index.html?draft=1&rev=1&r=1";
const draft = (revision: number, chars = 100) => ({
  ref: "artifacts/a/index.html",
  revision,
  chars
});

describe("useDesignDraftSource", () => {
  it("asks the draft's source URL and hands over the tail with the characters streamed", async () => {
    const ask = vi.fn(async () => "<p>hi");
    const { result } = renderHook(() => useDesignDraftSource(FRAME, draft(1), ask));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(ask).toHaveBeenCalledWith(
      "mokun-design://localhost/abc/artifacts/a/index.html?draft=1&source=1",
      expect.any(AbortSignal)
    );
    expect(result.current).toEqual({ ref: "artifacts/a/index.html", tail: "<p>hi", chars: 100 });
  });

  it("asks nothing without a draft, and drops the source when the draft ends", async () => {
    const ask = vi.fn(async () => "<p>hi");
    const { result, rerender } = renderHook(({ src, d }) => useDesignDraftSource(src, d, ask), {
      initialProps: { src: FRAME as string | null, d: draft(1) as ReturnType<typeof draft> | null }
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    rerender({ src: "mokun-design://localhost/abc/artifacts/a/index.html?r=2", d: null });
    await waitFor(() => expect(result.current).toBeNull());
    ask.mockClear();
    rerender({ src: null, d: null });
    expect(ask).not.toHaveBeenCalled();
  });

  it("keeps the last source when an ask fails, and follows a newer revision", async () => {
    const ask = vi
      .fn<(url: string, signal: AbortSignal) => Promise<string | null>>()
      .mockResolvedValueOnce("<p>one")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue("<p>one two");
    const { result, rerender } = renderHook(({ d }) => useDesignDraftSource(FRAME, d, ask), {
      initialProps: { d: draft(1, 10) }
    });
    await waitFor(() => expect(result.current?.tail).toBe("<p>one"));
    rerender({ d: draft(2, 20) });
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    expect(result.current?.tail).toBe("<p>one");
    rerender({ d: draft(3, 30) });
    await waitFor(
      () =>
        expect(result.current).toEqual({
          ref: "artifacts/a/index.html",
          tail: "<p>one two",
          chars: 30
        }),
      { timeout: 3000 }
    );
  });
});
