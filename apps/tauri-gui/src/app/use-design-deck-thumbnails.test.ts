// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignDeckSlide } from "../domain/design-presenter.js";
import { useDesignDeckThumbnails } from "./use-design-deck-thumbnails.js";

const slide = (index: number, hash: string): DesignDeckSlide => ({
  index,
  title: `S${index}`,
  notes: "",
  id: hash,
  hash,
  selector: `#${hash}`
});
const page = { sessionId: "s1", ref: "artifacts/deck/deck.html" };

function setup(initial: DesignDeckSlide[]) {
  let waiting: Array<() => void> = [];
  const executeRaw = vi.fn(
    (_method: string, params: { index: number }) =>
      new Promise((resolve) => {
        waiting.push(() =>
          resolve({ kind: "ok", result: { success: true, jpegBase64: `IMG${params.index}` } })
        );
      })
  );
  const chatStore = { executeRaw } as never;
  const view = renderHook(
    (props: { slides: DesignDeckSlide[]; ref?: string }) =>
      useDesignDeckThumbnails({
        chatStore,
        page: { ...page, ref: props.ref ?? page.ref },
        slides: props.slides
      }),
    { initialProps: { slides: initial } as { slides: DesignDeckSlide[]; ref?: string } }
  );
  const flush = async (): Promise<void> => {
    const run = waiting;
    waiting = [];
    await act(async () => {
      run.forEach((resolve) => resolve());
    });
  };
  return { executeRaw, view, flush };
}

describe("useDesignDeckThumbnails", () => {
  it("renders at most three at once and asks each slide once", async () => {
    const slides = [0, 1, 2, 3, 4].map((i) => slide(i, `h${i}`));
    const { executeRaw, view, flush } = setup(slides);
    act(() => {
      slides.forEach((entry) => view.result.current.request(entry));
      slides.forEach((entry) => view.result.current.request(entry));
    });
    expect(executeRaw).toHaveBeenCalledTimes(3);
    expect(executeRaw).toHaveBeenCalledWith("getDesignDeckThumbnail", {
      sessionId: "s1",
      path: page.ref,
      index: 0,
      hash: "h0"
    });
    await flush();
    await waitFor(() => expect(executeRaw).toHaveBeenCalledTimes(5));
    await flush();
    expect(view.result.current.get(slides[4]!)).toBe("data:image/jpeg;base64,IMG4");
  });

  it("keeps a picture when the slide moves, and asks again for a changed hash", async () => {
    const [a, b] = [slide(0, "ha"), slide(1, "hb")];
    const { executeRaw, view, flush } = setup([a, b]);
    act(() => {
      view.result.current.request(a);
      view.result.current.request(b);
    });
    await flush();
    expect(executeRaw).toHaveBeenCalledTimes(2);
    view.rerender({ slides: [slide(0, "hb"), slide(1, "ha")] });
    act(() => {
      view.result.current.request(slide(0, "hb"));
      view.result.current.request(slide(1, "ha"));
    });
    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(view.result.current.get(slide(1, "ha"))).toBe("data:image/jpeg;base64,IMG0");
    const edited = slide(1, "ha2");
    view.rerender({ slides: [slide(0, "hb"), edited] });
    act(() => view.result.current.request(edited));
    expect(executeRaw).toHaveBeenCalledTimes(3);
    expect(executeRaw).toHaveBeenLastCalledWith("getDesignDeckThumbnail", {
      sessionId: "s1",
      path: page.ref,
      index: 1,
      hash: "ha2"
    });
  });

  it("drops the answer for a page left", async () => {
    const a = slide(0, "ha");
    const { view, flush } = setup([a]);
    act(() => view.result.current.request(a));
    view.rerender({ slides: [a], ref: "artifacts/other/other.html" });
    await flush();
    expect(view.result.current.get(a)).toBeUndefined();
  });
});
