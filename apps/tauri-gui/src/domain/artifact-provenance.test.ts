import { describe, expect, it } from "vitest";

import type { ArtifactLineageSource, ArtifactLineageView } from "./artifact-lineage.js";
import {
  copiedFromText,
  folderKey,
  provenanceText,
  provenanceView,
  type ProvenanceWorld
} from "./artifact-provenance.js";

const target = { kind: "design", ref: "artifacts/x" } as const;
const lineageOf = (source: ArtifactLineageSource): ArtifactLineageView => ({
  source,
  target,
  at: 0
});

const world: ProvenanceWorld = {
  chatProjectIds: new Set(["chat-1"]),
  designProjectIds: new Set(["design-1"]),
  activeChatProjectId: "chat-1",
  codeWorkspace: "/work/mokun-web",
  recentFolders: null
};

describe("provenanceText", () => {
  it("words each kind of source in plain language, never as lineage", () => {
    expect(provenanceText({ kind: "chat", title: "Pitch Q4" }, "from")).toBe(
      "From your chat “Pitch Q4”"
    );
    expect(provenanceText({ kind: "design", title: "Landing" }, "from")).toBe(
      "From the design “Landing”"
    );
    expect(provenanceText({ kind: "workspace", path: "/work/mokun-web" }, "from")).toBe(
      "From your app “mokun-web”"
    );
    expect(provenanceText({ kind: "library" }, "from")).toBe("From the library");
  });

  it("names the app by its folder, whatever the separator", () => {
    expect(provenanceText({ kind: "workspace", path: "C:\\work\\shop\\" }, "from")).toBe(
      "From your app “shop”"
    );
  });

  it("drops the quotes when the source has no name", () => {
    expect(provenanceText({ kind: "chat" }, "from")).toBe("From your chat");
    expect(provenanceText({ kind: "design" }, "copied")).toBe("Copied from the design");
  });

  it("words the start of a page's history with the same names", () => {
    expect(copiedFromText(lineageOf({ kind: "chat", title: "Pitch Q4" }))).toBe(
      "Copied from your chat “Pitch Q4”"
    );
  });
});

describe("provenanceView", () => {
  it("leads a chat page back to its chat with the page pinned", () => {
    const view = provenanceView(
      lineageOf({
        kind: "chat",
        projectId: "chat-1",
        sessionId: "s-1",
        ref: "artifacts/pitch/index.html",
        title: "Pitch Q4"
      }),
      undefined,
      world
    )!;
    expect(view.route).toEqual({
      kind: "chat",
      projectId: "chat-1",
      sessionId: "s-1",
      path: "artifacts/pitch/index.html"
    });
  });

  it("opens the chat without a pin when the source is a unit folder", () => {
    const view = provenanceView(
      lineageOf({ kind: "chat", sessionId: "s-1", ref: "artifacts/pitch" }),
      undefined,
      world
    )!;
    expect(view.route).toEqual({ kind: "chat", projectId: "chat-1", sessionId: "s-1" });
  });

  it("leads a design to the Design tab on that design", () => {
    const view = provenanceView(
      lineageOf({
        kind: "design",
        projectId: "design-1",
        sessionId: "s-d",
        ref: "artifacts/landing",
        title: "Landing"
      }),
      undefined,
      world
    )!;
    expect(view.route).toEqual({ kind: "design", projectId: "design-1" });
  });

  it("leads an app to the Code tab when this window shows that folder", () => {
    const view = provenanceView(
      lineageOf({ kind: "workspace", path: "/work/mokun-web/", ref: "site/index.html" }),
      undefined,
      world
    )!;
    expect(view.route).toEqual({
      kind: "workspace",
      root: "/work/mokun-web/",
      file: "site/index.html"
    });
  });

  it("says a vanished source is gone and offers nothing", () => {
    const chat = provenanceView(
      lineageOf({ kind: "chat", projectId: "chat-9", sessionId: "s-1", title: "Pitch Q4" }),
      undefined,
      world
    )!;
    expect(chat).toEqual({
      text: "From your chat “Pitch Q4” (no longer available)",
      route: null,
      state: "gone"
    });
    const design = provenanceView(
      lineageOf({ kind: "design", projectId: "design-9", title: "Landing" }),
      undefined,
      world
    )!;
    expect(design.route).toBeNull();
    expect(design.text).toContain("no longer available");
  });

  it("says an app of another folder is not open here", () => {
    const view = provenanceView(
      lineageOf({ kind: "workspace", path: "/work/other", ref: "index.html" }),
      undefined,
      world
    )!;
    expect(view).toEqual({
      text: "From your app “other” (not open in this window)",
      route: null,
      state: "gone"
    });
  });

  it("opens another code folder the app can still open, and calls a vanished one gone", () => {
    const known: ProvenanceWorld = {
      ...world,
      recentFolders: new Map([[folderKey("/work/shop/"), "recent-7"]])
    };
    const lineage = (path: string) =>
      lineageOf({ kind: "workspace", path, ref: "site/index.html", title: "Shop" });
    expect(provenanceView(lineage("/work/shop"), undefined, known)).toEqual({
      text: "From your app “shop”",
      route: { kind: "workspace", root: "/work/shop", recentId: "recent-7" },
      state: "from"
    });
    // This window's own folder keeps the pin on the page.
    expect(provenanceView(lineage("/work/mokun-web"), undefined, known)?.route).toEqual({
      kind: "workspace",
      root: "/work/mokun-web",
      file: "site/index.html"
    });
    expect(provenanceView(lineage("/work/missing"), undefined, known)).toEqual({
      text: "From your app “missing” (no longer available)",
      route: null,
      state: "gone"
    });
  });

  it("never words a source with the words source, lineage or provenance", () => {
    const kinds: ArtifactLineageSource[] = [
      { kind: "chat", title: "A" },
      { kind: "design", title: "B" },
      { kind: "workspace", path: "/w/c" },
      { kind: "library" }
    ];
    for (const source of kinds) {
      expect(provenanceView(lineageOf(source), undefined, world)!.text).not.toMatch(
        /lineage|provenance|source/i
      );
    }
  });
});

describe("provenanceView with the runtime's facts", () => {
  const chatSource: ArtifactLineageSource = {
    kind: "chat",
    projectId: "chat-1",
    sessionId: "s-1",
    ref: "artifacts/pitch/index.html",
    title: "Pitch Q4"
  };

  it("offers the newer source as the one way to View it", () => {
    const view = provenanceView(lineageOf(chatSource), { sourceNewer: { modifiedAt: 9 } }, world)!;
    expect(view.text).toBe("Newer version in “Pitch Q4” · View");
    expect(view.state).toBe("newer");
    expect(view.route).toMatchObject({ kind: "chat", sessionId: "s-1" });
    expect(
      provenanceView(lineageOf({ kind: "library" }), { sourceNewer: { modifiedAt: 9 } }, world)!
        .text
    ).toBe("Newer version in the library · View");
    expect(
      provenanceView(
        lineageOf({ kind: "chat", sessionId: "s-1", projectId: "chat-1" }),
        {
          sourceNewer: { modifiedAt: 9 }
        },
        world
      )!.text
    ).toBe("Newer version available · View");
  });

  it("words a gone source as unavailable, whatever else it says", () => {
    const view = provenanceView(
      lineageOf(chatSource),
      { sourceGone: true, sourceNewer: { modifiedAt: 9 } },
      world
    )!;
    expect(view).toEqual({
      text: "From your chat “Pitch Q4” (no longer available)",
      route: null,
      state: "gone"
    });
  });

  it("keeps an unreachable newer source as the plain wording", () => {
    const view = provenanceView(
      lineageOf({ ...chatSource, projectId: "chat-9" }),
      { sourceNewer: { modifiedAt: 9 } },
      world
    )!;
    expect(view.state).toBe("gone");
    expect(view.route).toBeNull();
  });

  it("gives a source page a quiet chip to its newest changed copy", () => {
    const copy = (kind: "design" | "library" | "code", projectId: string, modifiedAt: number) => ({
      target: { kind, ref: "x", projectId, path: "/work/mokun-web" },
      modifiedAt
    });
    const view = provenanceView(
      undefined,
      { copiesNewer: [copy("library", "", 1), copy("design", "design-1", 5)] },
      world
    )!;
    expect(view).toEqual({
      text: "Changed in Design · View",
      route: { kind: "design", projectId: "design-1" },
      state: "changed"
    });
    expect(provenanceView(undefined, { copiesNewer: [copy("code", "", 1)] }, world)!.text).toBe(
      "Changed in your app · View"
    );
    expect(provenanceView(undefined, { copiesNewer: [copy("library", "", 1)] }, world)!.text).toBe(
      "Changed in the library · View"
    );
  });

  it("shows nothing for a page with no link, or whose changed copy this window cannot open", () => {
    expect(provenanceView(undefined, undefined, world)).toBeNull();
    expect(
      provenanceView(
        undefined,
        {
          copiesNewer: [
            { target: { kind: "design", ref: "x", projectId: "design-9" }, modifiedAt: 1 }
          ]
        },
        world
      )
    ).toBeNull();
  });
});
