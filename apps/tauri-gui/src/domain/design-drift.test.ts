import { describe, expect, it, vi } from "vitest";
import { driftBadge, pageDrift, readPageDrift } from "./design-drift.js";
import { readDesignPreviews } from "./design-catalog.js";

describe("readPageDrift", () => {
  it("reads the changed components and tokens", () => {
    expect(readPageDrift({ components: ["Button", "Card"], tokens: ["--accent"] })).toEqual({
      drift: { components: ["Button", "Card"], tokens: ["--accent"] }
    });
  });

  it("ignores a missing, malformed or empty report", () => {
    expect(readPageDrift(undefined)).toEqual({});
    expect(readPageDrift("outdated")).toEqual({});
    expect(readPageDrift({ components: [3, ""], tokens: "x" })).toEqual({});
  });

  it("rides on the pages of a preview listing", () => {
    const units = readDesignPreviews({
      units: [
        {
          sessionId: "s1",
          unit: "artifacts/landing",
          modifiedAt: 1,
          pages: [
            {
              ref: "artifacts/landing/index.html",
              absolutePath: "/x/index.html",
              drift: { components: ["Hero"], tokens: [] }
            },
            { ref: "artifacts/landing/b.html", absolutePath: "/x/b.html" }
          ]
        }
      ]
    });
    expect(units[0]?.pages[0]?.drift).toEqual({ components: ["Hero"], tokens: [] });
    expect(units[0]?.pages[1]?.drift).toBeUndefined();
  });
});

describe("driftBadge update", () => {
  it("adds Update pages only when the page can be restyled, disabled while it must wait", () => {
    const drift = { components: ["Button"], tokens: [] };
    expect(driftBadge(drift).update).toBeUndefined();
    const onClick = vi.fn();
    const badge = driftBadge(drift, { onClick, disabled: true });
    expect(badge.update).toMatchObject({ label: "Update pages", disabled: true });
    badge.update?.onClick();
    expect(onClick).toHaveBeenCalledOnce();
    for (const word of ["drift", "token", "restyle"]) {
      expect(badge.update?.label.toLowerCase()).not.toContain(word);
    }
  });
});

describe("driftBadge", () => {
  it("lists what changed in the tooltip", () => {
    const badge = driftBadge({ components: ["Button"], tokens: ["--accent", "--radius"] });
    expect(badge.text).toBe("Styles changed");
    expect(badge.title).toContain("Button");
    expect(badge.title).toContain("--accent, --radius");
  });

  it("names only the kind that changed", () => {
    const badge = driftBadge({ components: [], tokens: ["--accent"] });
    expect(badge.title).not.toContain("Components");
  });
});

describe("pageDrift", () => {
  const units = readDesignPreviews({
    units: [
      {
        sessionId: "s1",
        unit: "artifacts/a",
        modifiedAt: 1,
        pages: [
          { ref: "artifacts/a/x.html", absolutePath: "/x", drift: { components: ["Nav"] } },
          { ref: "artifacts/a/y.html", absolutePath: "/y" }
        ]
      }
    ]
  });

  it("finds the drift of a listed page of that chat only", () => {
    expect(pageDrift(units, "s1", "artifacts/a/x.html")).toEqual({
      components: ["Nav"],
      tokens: []
    });
    expect(pageDrift(units, "s2", "artifacts/a/x.html")).toBeUndefined();
    expect(pageDrift(units, "s1", "artifacts/a/y.html")).toBeUndefined();
    expect(pageDrift(units, "s1", "artifacts/missing.html")).toBeUndefined();
  });
});
