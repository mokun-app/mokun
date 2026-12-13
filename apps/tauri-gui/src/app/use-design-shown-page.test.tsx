// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { designPageId, type DesignPreviewPage } from "../domain/design-catalog.js";
import type { DesignPreviews } from "./use-design-previews.js";
import { useDesignShownPage } from "./use-design-shown-page.js";

const page = (ref: string, modifiedAt = 1): DesignPreviewPage => ({
  sessionId: "s1",
  ref,
  absolutePath: `/chats/s1/${ref}`,
  title: ref.toUpperCase(),
  modifiedAt
});
const A = page("artifacts/site/index.html");
const B = page("artifacts/site/b.html", 2);

function setup() {
  const previews: DesignPreviews = {
    units: [{ sessionId: "s1", unit: "artifacts/site", modifiedAt: 2, pages: [A, B] }],
    selected: A,
    selectedPageId: designPageId(A),
    selectPage: vi.fn(),
    followNewest: vi.fn(),
    newerAvailable: false,
    pageById: () => undefined,
    focus: { wish: false, onTaken: vi.fn() },
    opening: { view: null, onTaken: vi.fn() }
  };
  const hook = renderHook(
    (props: { selected: DesignPreviewPage | null }) =>
      useDesignShownPage({ previews, selected: props.selected }),
    { initialProps: { selected: A as DesignPreviewPage | null } }
  );
  return { hook, previews };
}

describe("useDesignShownPage", () => {
  it("shows the pick with its file state", () => {
    const { hook } = setup();
    expect(hook.result.current.page).toEqual({
      sessionId: "s1",
      ref: A.ref,
      modifiedAt: 1,
      title: A.title
    });
    expect(hook.result.current.linked).toBe(false);
  });

  it("makes a design page a link led to the pick", () => {
    const { hook, previews } = setup();
    act(() => hook.result.current.follow(B.ref));
    expect(previews.selectPage).toHaveBeenCalledWith(designPageId(B));
    expect(hook.result.current.linked).toBe(false);
  });

  it("keeps the pick and shows another file of the folder a link led to", () => {
    const { hook, previews } = setup();
    const before = hook.result.current.page;
    act(() => hook.result.current.follow("artifacts/site/pages/team.html"));
    expect(previews.selectPage).not.toHaveBeenCalled();
    expect(hook.result.current.linked).toBe(true);
    expect(hook.result.current.page).toEqual({
      sessionId: "s1",
      ref: "artifacts/site/pages/team.html",
      title: "team.html"
    });
    // Back to the pick by a link: the pick shows again, nothing is selected anew.
    act(() => hook.result.current.follow(A.ref));
    expect(previews.selectPage).not.toHaveBeenCalled();
    expect(hook.result.current.page).toEqual(before);
  });

  it("leaves a linked file on a new pick", () => {
    const { hook, previews } = setup();
    act(() => hook.result.current.follow("artifacts/site/pages/team.html"));
    act(() => hook.result.current.previews.selectPage(designPageId(A)));
    expect(previews.selectPage).toHaveBeenCalledWith(designPageId(A));
    expect(hook.result.current.page?.ref).toBe(A.ref);

    act(() => hook.result.current.follow("artifacts/site/pages/team.html"));
    hook.rerender({ selected: B });
    expect(hook.result.current.page?.ref).toBe(B.ref);
  });

  it("ignores a followed ref outside the pick's folder or that is not a page", () => {
    const { hook, previews } = setup();
    for (const forged of [
      "library/x.html",
      "artifacts/other/index.html",
      "artifacts/site/app.js",
      "artifacts/sitex/index.html"
    ]) {
      act(() => hook.result.current.follow(forged));
    }
    expect(hook.result.current.linked).toBe(false);
    expect(previews.selectPage).not.toHaveBeenCalled();
    expect(hook.result.current.page?.ref).toBe(A.ref);
  });
});
