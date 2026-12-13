import { describe, expect, it } from "vitest";
import type { FrameShowing } from "./use-design-frame-loader.js";
import { frameNavigation } from "./use-design-frame-navigation.js";

const port = { stage: async () => "u", release: async () => undefined };
const wanted = {
  port,
  connectionId: "c1",
  page: { sessionId: "s1", ref: "artifacts/a/a.html", modifiedAt: 5 },
  version: null
};
const showingPage: FrameShowing = {
  connectionId: "c1",
  key: "s1/artifacts/a/a.html",
  version: null,
  revision: null
};

describe("frameNavigation", () => {
  it("keeps what the frame already shows and opens what it does not", () => {
    const previous = { key: "s1/artifacts/a/a.html", modifiedAt: 5 };
    expect(frameNavigation({ wanted, previous, showing: showingPage })).toEqual({ kind: "keep" });
    expect(frameNavigation({ wanted, previous: { key: null }, showing: null })).toEqual({
      kind: "open",
      target: { sessionId: "s1", ref: "artifacts/a/a.html" },
      version: null,
      keepScroll: false,
      revision: null
    });
  });

  it("loads the shown file again when it changed, keeping the scroll", () => {
    const step = frameNavigation({
      wanted,
      previous: { key: "s1/artifacts/a/a.html", modifiedAt: 4 },
      showing: showingPage
    });
    expect(step).toMatchObject({ kind: "open", keepScroll: true });
  });

  it("opens an earlier version when one is asked for and leaves it again", () => {
    const previous = { key: "s1/artifacts/a/a.html", modifiedAt: 5 };
    expect(
      frameNavigation({ wanted: { ...wanted, version: "run-7" }, previous, showing: showingPage })
    ).toMatchObject({
      kind: "open",
      version: "run-7"
    });
    expect(
      frameNavigation({
        wanted,
        previous,
        showing: { ...showingPage, version: "run-7" }
      })
    ).toMatchObject({ kind: "open", version: null });
  });

  it("shows the draft in place of the page, never with a version, and the page again after it", () => {
    const draft = { sessionId: "s1", ref: "artifacts/new/new.html", revision: 3 };
    const step = frameNavigation({
      wanted: { ...wanted, version: "run-7", draft },
      previous: { key: "s1/artifacts/a/a.html", modifiedAt: 5 },
      showing: showingPage
    });
    expect(step).toEqual({
      kind: "open",
      target: { sessionId: "s1", ref: "artifacts/new/new.html" },
      version: null,
      keepScroll: false,
      revision: 3
    });
    const drafting: FrameShowing = {
      connectionId: "c1",
      key: "s1/artifacts/new/new.html",
      version: null,
      revision: 3
    };
    expect(
      frameNavigation({
        wanted: { ...wanted, draft: { ...draft, revision: 4 } },
        previous: { key: "s1/artifacts/new/new.html" },
        showing: drafting
      })
    ).toEqual({ kind: "keep" });
    // The write settled: the page itself loads once more, even where it is the same file.
    expect(
      frameNavigation({
        wanted: { ...wanted, page: { ...wanted.page, ref: "artifacts/new/new.html" } },
        previous: { key: "s1/artifacts/new/new.html" },
        showing: drafting
      })
    ).toMatchObject({ kind: "open", revision: null, keepScroll: true });
  });

  it("clears the frame without a bridge, a connection or a page", () => {
    const previous = { key: null };
    expect(
      frameNavigation({ wanted: { ...wanted, port: undefined }, previous, showing: null })
    ).toEqual({ kind: "clear" });
    expect(
      frameNavigation({ wanted: { ...wanted, connectionId: null }, previous, showing: null })
    ).toEqual({ kind: "clear" });
    expect(frameNavigation({ wanted: { ...wanted, page: null }, previous, showing: null })).toEqual(
      { kind: "clear" }
    );
  });
});
