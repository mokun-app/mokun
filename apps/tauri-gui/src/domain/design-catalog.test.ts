import { describe, expect, it } from "vitest";

import {
  exportFormatsForPage,
  isCurrentDesignSystem,
  pageOffersDesignWork,
  matchingDesignSystems,
  nextDesignSelection,
  readDesignSystemPreview,
  readDesignCover,
  readDesignFact,
  readDesignPack,
  readDesignPins,
  readDesignPreviews,
  readDesignCatalogPreview
} from "./design-catalog.js";
import { designUnitExports, isVideoExport, videoDurationParam } from "./design-export.js";

describe("design catalog readers", () => {
  it("reads the pack and drops malformed entries", () => {
    const pack = readDesignPack({
      available: true,
      outputTypes: [
        { id: "deck", skill: "design-deck", title: "Slides", icon: "presentation-chart" },
        {
          id: "html_email",
          title: "HTML email",
          icon: "envelope",
          description: "An email that survives every inbox."
        },
        { id: "Not An Id" },
        { id: 3 }
      ],
      templates: [
        { id: "mobile-app", outputType: "app_mockup", title: "Mobile App", description: "d" },
        { id: "", outputType: "deck" }
      ],
      designSystems: [{ id: "minimal", title: "Minimal", swatches: ["#111111", "red", 3] }]
    });
    expect(pack.available).toBe(true);
    // No client whitelist: a type the runtime adds is read as long as its id is shaped like one.
    expect(pack.outputTypes).toEqual([
      { id: "deck", title: "Slides", icon: "presentation-chart" },
      {
        id: "html_email",
        title: "HTML email",
        icon: "envelope",
        description: "An email that survives every inbox."
      }
    ]);
    expect(pack.templates.map((t) => t.id)).toEqual(["mobile-app"]);
    expect(pack.designSystems[0]?.swatches).toEqual(["#111111"]);
    expect(readDesignPack(null).available).toBe(false);
  });

  it("reads a project's design fact, a cover and previews", () => {
    expect(readDesignFact({ outputType: "website", template: "saas-landing" })).toEqual({
      outputType: "website",
      template: "saas-landing"
    });
    expect(readDesignFact({ outputType: "poster" })).toEqual({ outputType: "poster" });
    expect(readDesignFact({ outputType: "../poster" })).toBeUndefined();
    expect(readDesignFact({ outputType: "" })).toBeUndefined();
    expect(
      readDesignCover({ cover: { ref: "artifacts/a/a.html", jpegBase64: "AAA", sessionId: "s" } })
    ).toMatchObject({ imageUrl: "data:image/jpeg;base64,AAA" });
    expect(readDesignCover({ cover: null })).toBeNull();
    expect(
      readDesignPreviews({
        units: [
          {
            sessionId: "s1",
            unit: "artifacts/a",
            modifiedAt: 2,
            pages: [{ ref: "artifacts/a/a.html", absolutePath: "/p/a.html", title: "A" }]
          },
          { unit: "artifacts/empty", pages: [] }
        ]
      })
    ).toEqual([
      {
        sessionId: "s1",
        unit: "artifacts/a",
        modifiedAt: 2,
        pages: [
          {
            sessionId: "s1",
            ref: "artifacts/a/a.html",
            absolutePath: "/p/a.html",
            title: "A",
            modifiedAt: 0
          }
        ]
      }
    ]);
  });

  it("follows the newest page by time, the shown chat's first (Swift nextSelection)", () => {
    const page = (sessionId: string, ref: string, modifiedAt: number) => ({
      sessionId,
      ref,
      absolutePath: `/p/${ref}`,
      modifiedAt
    });
    const units = [
      {
        sessionId: "s1",
        unit: "artifacts/new",
        modifiedAt: 9,
        pages: [
          page("s1", "artifacts/new/a.html", 5),
          page("s1", "artifacts/new/c.html", 9),
          page("s1", "artifacts/new/b.html", 7)
        ]
      },
      {
        sessionId: "s2",
        unit: "artifacts/other",
        modifiedAt: 20,
        pages: [page("s2", "artifacts/other/y.html", 20)]
      }
    ];
    expect(nextDesignSelection(units, null, true, "s1")).toBe("s1/artifacts/new/c.html");
    expect(nextDesignSelection(units, "s1/artifacts/new/a.html", false, "s1")).toBe(
      "s1/artifacts/new/a.html"
    );
    expect(nextDesignSelection(units, "s1/gone.html", false, "s1")).toBe("s1/artifacts/new/c.html");
    expect(nextDesignSelection(units, null, true, "fresh")).toBe("s2/artifacts/other/y.html");
    expect(nextDesignSelection([], null, true, "s1")).toBeNull();
  });

  it("reads a system preview and knows the project's current system", () => {
    const preview = readDesignSystemPreview({
      success: true,
      preview: {
        system: { id: "acme", title: "Acme Glass", swatches: ["#F2F2F4", "x"], imported: true },
        markdown: "# Acme"
      }
    });
    expect(preview).toMatchObject({
      system: { id: "acme", swatches: ["#F2F2F4"], imported: true },
      markdown: "# Acme"
    });
    expect(readDesignSystemPreview({ success: false })).toBeNull();
    const system = preview!.system;
    expect(
      isCurrentDesignSystem(system, { outputType: "deck", importedDesignSystem: "Acme Glass" })
    ).toBe(true);
    expect(isCurrentDesignSystem(system, { outputType: "deck", designSystem: "minimal" })).toBe(
      false
    );
    expect(matchingDesignSystems([system], "glass").length).toBe(1);
    expect(matchingDesignSystems([system], "mono")).toEqual([]);
  });
});

describe("round 3 catalog fields", () => {
  it("reads the catalog's default type only when the catalog serves it", () => {
    const types = [{ id: "auto", title: "Auto", icon: "sparkle" }, { id: "deck" }];
    expect(
      readDesignPack({ outputTypes: types, defaultOutputType: "auto" }).defaultOutputType
    ).toBe("auto");
    expect(
      readDesignPack({ outputTypes: types, defaultOutputType: "nope" }).defaultOutputType
    ).toBe(undefined);
    expect(readDesignPack({ outputTypes: types }).defaultOutputType).toBe(undefined);
  });

  it("offers a unit's own export formats, and all of them from an older runtime", () => {
    const page = { ref: "artifacts/a/a.html", absolutePath: "/a.html" };
    const [site, old] = readDesignPreviews({
      units: [
        { sessionId: "s", unit: "artifacts/a", pages: [page], exports: ["pdf", "html", "bogus"] },
        { sessionId: "s", unit: "artifacts/b", pages: [page] }
      ]
    });
    expect(designUnitExports(site!)).toEqual(["pdf", "html"]);
    expect(designUnitExports(old!)).toEqual(["pdf", "png", "html", "zip", "pptx"]);
  });

  it("reads what a folder is, and drops a kind it does not know", () => {
    const page = { ref: "artifacts/a/a.html", absolutePath: "/a.html" };
    const kinds = readDesignPreviews({
      units: ["deck", "film", "page", "poster", undefined].map((kind, index) => ({
        sessionId: "s",
        unit: `artifacts/u${index}`,
        pages: [page],
        kind
      }))
    }).map((unit) => unit.kind);
    expect(kinds).toEqual(["deck", "film", "page", undefined, undefined]);
  });

  it("reads video exports in the runtime's order and never offers them to an older runtime", () => {
    const page = { ref: "artifacts/a/a.html", absolutePath: "/a.html" };
    const [motion] = readDesignPreviews({
      units: [
        {
          sessionId: "s",
          unit: "artifacts/a",
          pages: [page],
          exports: ["mp4", "gif", "mp4", "webm", "html", "mov"]
        }
      ]
    });
    expect(designUnitExports(motion!)).toEqual(["mp4", "gif", "webm", "html"]);
    expect(isVideoExport("gif")).toBe(true);
    expect(isVideoExport("png")).toBe(false);
    expect(videoDurationParam("auto")).toBe(undefined);
    expect(videoDurationParam(10)).toBe(10);
  });

  it("reads which pages the runtime names a design medium for, in the asked chat only", () => {
    const units = readDesignPreviews({
      units: [
        {
          sessionId: "s1",
          unit: "artifacts/a",
          pages: [
            { ref: "artifacts/a/deck.html", absolutePath: "/a/deck.html", medium: "deck" },
            { ref: "artifacts/a/note.html", absolutePath: "/a/note.html", medium: "" },
            // Revised often is a reason to open in Design, not a design medium.
            { ref: "artifacts/a/app.html", absolutePath: "/a/app.html", openInDesign: true }
          ]
        },
        {
          sessionId: "s2",
          unit: "artifacts/a",
          pages: [{ ref: "artifacts/a/deck.html", absolutePath: "/a/deck.html" }]
        }
      ]
    });
    expect(pageOffersDesignWork(units, "s1", "artifacts/a/deck.html")).toBe(true);
    expect(pageOffersDesignWork(units, "s1", "artifacts/a/note.html")).toBe(false);
    expect(pageOffersDesignWork(units, "s1", "artifacts/a/app.html")).toBe(false);
    expect(pageOffersDesignWork(units, "s2", "artifacts/a/deck.html")).toBe(false);
    expect(pageOffersDesignWork(units, "s1", "artifacts/none.html")).toBe(false);
  });

  it("names the formats of the unit that holds a page, and none for a page no unit holds", () => {
    const units = readDesignPreviews({
      units: [
        {
          sessionId: "s1",
          unit: "artifacts/deck",
          pages: [{ ref: "artifacts/deck/index.html", absolutePath: "/d.html" }],
          exports: ["pdf", "pptx"]
        },
        {
          sessionId: "s2",
          unit: "artifacts/deck",
          pages: [{ ref: "artifacts/deck/index.html", absolutePath: "/e.html" }],
          exports: ["mp4"]
        }
      ]
    });
    expect(exportFormatsForPage(units, "s1", "artifacts/deck/index.html")).toEqual(["pdf", "pptx"]);
    expect(exportFormatsForPage(units, "s2", "artifacts/deck/index.html")).toEqual(["mp4"]);
    expect(exportFormatsForPage(units, "s1", "@fs/Users/me/site/index.html")).toBeNull();
    expect(exportFormatsForPage([], "s1", "artifacts/deck/index.html")).toBeNull();
  });

  it("reads a catalog picture as a data URL, null without one", () => {
    expect(readDesignCatalogPreview({ success: true, jpeg: "AAA" })).toBe(
      "data:image/jpeg;base64,AAA"
    );
    expect(readDesignCatalogPreview({ success: true, jpeg: null })).toBeNull();
    expect(readDesignCatalogPreview({ success: false, error: "no Chromium" })).toBeNull();
  });
});

describe("comment pins on a motion page", () => {
  const entry = {
    id: "cm-1",
    anchor: {
      selector: "h1",
      label: "Heading",
      rect: { x: 0, y: 0, width: 1, height: 1 },
      viewport: { width: 1, height: 1 }
    },
    text: "Slower"
  };

  it("keeps the time and scene a pin was placed at", () => {
    const { pins } = readDesignPins({
      revision: 3,
      comments: [
        { ...entry, at: 3.2, scene: "reveal" },
        { ...entry, id: "cm-2", at: 1 },
        { ...entry, id: "cm-3" },
        { ...entry, id: "cm-4", at: "soon", scene: "x" },
        { ...entry, id: "cm-5", at: -1, scene: "x" }
      ]
    });
    expect(pins.map((pin) => [pin.at, pin.scene])).toEqual([
      [3.2, "reveal"],
      [1, undefined],
      [undefined, undefined],
      [undefined, undefined],
      [undefined, undefined]
    ]);
  });
});
