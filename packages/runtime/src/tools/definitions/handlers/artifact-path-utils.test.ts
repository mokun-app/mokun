import { describe, expect, it } from "vitest";
import {
  artifactReadPathCandidates,
  deriveArtifactPathFromContent,
  inferArtifactExtensionFromContent,
  normalizeArtifactRequestedPath,
  normalizeHtmlArtifactRequestedPath
} from "./artifact-path-utils.js";

describe("inferArtifactExtensionFromContent", () => {
  it("detects html, markdown, and json", () => {
    expect(inferArtifactExtensionFromContent("<!doctype html><html><body></body></html>")).toBe(
      ".html"
    );
    expect(inferArtifactExtensionFromContent("# Weekly summary\n\n- item")).toBe(".md");
    expect(inferArtifactExtensionFromContent('{"title":"demo"}')).toBe(".json");
  });
});

describe("normalizeArtifactRequestedPath", () => {
  it("keeps explicit extensions", () => {
    expect(normalizeArtifactRequestedPath("artifacts/demo/report.md", "# Title\n\nBody")).toBe(
      "artifacts/demo/report.md"
    );
  });

  it("corrects explicit markdown/text extensions when the content is HTML", () => {
    const html = "<!doctype html><html><head><title>Planner</title></head><body></body></html>";

    expect(normalizeArtifactRequestedPath("artifacts/demo/planner.md", html)).toBe(
      "artifacts/demo/planner.html"
    );
    expect(normalizeArtifactRequestedPath("artifacts/demo/planner.txt", html)).toBe(
      "artifacts/demo/planner.html"
    );
  });

  it("names the entry of an extension-less html path after its folder", () => {
    expect(
      normalizeArtifactRequestedPath(
        "artifacts/trip/northern-country/",
        "<!doctype html><html><body></body></html>"
      )
    ).toBe("artifacts/trip/northern-country/northern-country.html");
    expect(
      normalizeArtifactRequestedPath(
        "artifacts/demo/dashboard",
        "<html><head><title>Demo</title></head><body></body></html>"
      )
    ).toBe("artifacts/demo/dashboard/dashboard.html");
  });

  it("names the entry of an extension-less markdown path after its folder", () => {
    expect(normalizeArtifactRequestedPath("artifacts/notes/summary", "# Summary\n\nDetails")).toBe(
      "artifacts/notes/summary/summary.md"
    );
  });

  it("keeps a file name the request spells out, index included", () => {
    const html = "<!doctype html><html><body></body></html>";
    expect(normalizeArtifactRequestedPath("artifacts/todo/index.html", html)).toBe(
      "artifacts/todo/index.html"
    );
    expect(normalizeArtifactRequestedPath("fitness-dashboard/INDEX.md", html)).toBe(
      "fitness-dashboard/INDEX.html"
    );
  });

  it("keeps a generic index entry that has no naming folder", () => {
    const html = "<!doctype html><html><body></body></html>";
    expect(normalizeArtifactRequestedPath("artifacts/index.html", html)).toBe(
      "artifacts/index.html"
    );
    expect(normalizeArtifactRequestedPath("index.html", html)).toBe("index.html");
    expect(normalizeArtifactRequestedPath("artifacts/demo/.mokun/index.html", html)).toBe(
      "artifacts/demo/.mokun/index.html"
    );
  });

  it("writes to the entry a folder already holds instead of forking a twin", () => {
    const html = "<!doctype html><html><body></body></html>";
    const exists = (p: string) =>
      p === "artifacts/legacy/index.html" || p === "artifacts/renamed/renamed.html";
    expect(normalizeArtifactRequestedPath("artifacts/legacy", html, { exists })).toBe(
      "artifacts/legacy/index.html"
    );
    expect(normalizeArtifactRequestedPath("artifacts/fresh", html, { exists })).toBe(
      "artifacts/fresh/fresh.html"
    );
    expect(normalizeArtifactRequestedPath("artifacts/renamed/index.html", html, { exists })).toBe(
      "artifacts/renamed/renamed.html"
    );
    expect(normalizeArtifactRequestedPath("artifacts/fresh/index.html", html, { exists })).toBe(
      "artifacts/fresh/index.html"
    );
  });

  it("names a code-mode folder's entry index", () => {
    const html = "<!doctype html><html><body></body></html>";
    expect(normalizeArtifactRequestedPath("artifacts/site", html, { keepGenericEntry: true })).toBe(
      "artifacts/site/index.html"
    );
  });

  it("forces html specialized artifact paths to a folder-named html entry", () => {
    expect(normalizeHtmlArtifactRequestedPath("trip/planner")).toBe("trip/planner/planner.html");
    expect(normalizeHtmlArtifactRequestedPath("trip/index.json")).toBe("trip/index.html");
    expect(normalizeHtmlArtifactRequestedPath("trip/planner.md")).toBe("trip/planner.html");
  });
});

describe("deriveArtifactPathFromContent", () => {
  it("prefers an explicit title", () => {
    expect(
      deriveArtifactPathFromContent(
        "<!doctype html><html><body></body></html>",
        "Microsoft Copilot Overview"
      )
    ).toBe("microsoft-copilot-overview/microsoft-copilot-overview.html");
  });

  it.each([
    ["Квартальный отчёт", "квартальный-отчёт/квартальный-отчёт.html"],
    ["四半期レポート", "四半期レポート/四半期レポート.html"],
    ["تقرير المبيعات", "تقرير-المبيعات/تقرير-المبيعات.html"]
  ])("keeps the title's own script in the path (%s)", (title, expected) => {
    expect(deriveArtifactPathFromContent("<html></html>", title)).toBe(expected);
  });

  it("falls back to the document <title> then <h1>", () => {
    expect(
      deriveArtifactPathFromContent("<html><head><title>Q3 Deck</title></head><body></body></html>")
    ).toBe("q3-deck/q3-deck.html");
    expect(deriveArtifactPathFromContent("<html><body><h1>Sales Report</h1></body></html>")).toBe(
      "sales-report/sales-report.html"
    );
  });

  it("falls back to a markdown heading and infers the extension", () => {
    expect(deriveArtifactPathFromContent("# Weekly Summary\n\n- item")).toBe(
      "weekly-summary/weekly-summary.md"
    );
  });

  it("uses a generic slug when no title is available", () => {
    expect(deriveArtifactPathFromContent("just some plain text body")).toBe(
      "artifact/artifact.txt"
    );
  });
});

describe("artifactReadPathCandidates", () => {
  it("returns likely extension variants", () => {
    expect(artifactReadPathCandidates("demo/dashboard")).toEqual([
      "demo/dashboard",
      "demo/dashboard/dashboard.html",
      "demo/dashboard/dashboard.md",
      "demo/dashboard/dashboard.txt",
      "demo/dashboard/index.html",
      "demo/dashboard/index.md",
      "demo/dashboard/index.txt",
      "demo/dashboard.html",
      "demo/dashboard.md",
      "demo/dashboard.txt"
    ]);
  });

  it("falls back from a generic index entry to the folder-named entry", () => {
    expect(artifactReadPathCandidates("artifacts/demo/index.html")).toEqual([
      "artifacts/demo/index.html",
      "artifacts/demo/demo.html"
    ]);
    expect(artifactReadPathCandidates("artifacts/demo/report.md")).toEqual([
      "artifacts/demo/report.md"
    ]);
  });
});

describe("artifact path utils on hostile input", () => {
  it("normalizes a path with long slash runs inside it", () => {
    const hostile = `a${"/".repeat(100_000)}x`;
    expect(normalizeArtifactRequestedPath(hostile)).toContain("x");
    expect(artifactReadPathCandidates(hostile).length).toBeGreaterThan(0);
  });

  it("strips trailing slashes of a folder path", () => {
    expect(normalizeArtifactRequestedPath("artifacts/demo///")).toBe(
      normalizeArtifactRequestedPath("artifacts/demo/")
    );
  });

  it("derives a name from markdown with many blank lines before the heading", () => {
    const content = `${" \n".repeat(50_000)}# Weekly Summary\n`;
    expect(deriveArtifactPathFromContent(content)).toContain("weekly-summary");
  });

  it("finds a heading indented by a form feed or a no-break space", () => {
    expect(deriveArtifactPathFromContent("intro\n\f# Form Feed Title\n")).toContain(
      "form-feed-title"
    );
    expect(deriveArtifactPathFromContent("\u00a0# Spaced Title\n")).toContain("spaced-title");
  });
});
