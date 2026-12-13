import { describe, expect, it } from "vitest";
import type { DesignPreviewUnit } from "./design-catalog.js";
import { designOpenView } from "./design-open-view.js";

function unit(name: string, pages: number, kind?: DesignPreviewUnit["kind"]): DesignPreviewUnit {
  return {
    sessionId: "chat-1",
    unit: `artifacts/${name}`,
    modifiedAt: 1,
    ...(kind ? { kind } : {}),
    pages: Array.from({ length: pages }, (_, index) => ({
      sessionId: "chat-1",
      ref: `artifacts/${name}/p${index}.html`,
      absolutePath: `/x/${name}/p${index}.html`,
      modifiedAt: 1
    }))
  };
}

describe("designOpenView", () => {
  it("opens one deck on its slides, one page large, one film with its timeline", () => {
    expect(designOpenView([unit("talk", 1, "deck")])).toBe("deck");
    expect(designOpenView([unit("landing", 1, "page")])).toBe("page");
    expect(designOpenView([unit("reel", 1, "film")])).toBe("film");
  });

  it("reads a runtime that names no kind as a page", () => {
    expect(designOpenView([unit("landing", 1)])).toBe("page");
  });

  it("opens a website of several pages or several variants on the board", () => {
    expect(designOpenView([unit("site", 4, "page")])).toBe("board");
    expect(designOpenView([unit("talk", 2, "deck")])).toBe("board");
  });

  it("opens several different things on the board", () => {
    expect(designOpenView([unit("talk", 1, "deck"), unit("landing", 1, "page")])).toBe("board");
    expect(designOpenView([unit("a", 1, "page"), unit("b", 1, "page")])).toBe("board");
  });

  it("opens nothing while the design holds no page", () => {
    expect(designOpenView([])).toBeNull();
    expect(designOpenView([unit("empty", 0)])).toBeNull();
    expect(designOpenView([unit("empty", 0), unit("talk", 1, "deck")])).toBe("deck");
  });
});
