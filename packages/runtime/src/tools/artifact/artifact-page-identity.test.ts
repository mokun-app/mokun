import { describe, expect, it } from "vitest";
import { inferArtifactTitle, resolveArtifactTemplate } from "./artifact-page-identity.js";

describe("resolveArtifactTemplate", () => {
  it("takes the declared template, lowercased", () => {
    expect(resolveArtifactTemplate("artifacts/a.html", " Dashboard ")).toBe("dashboard");
  });

  it("keeps the template the page already carried", () => {
    expect(resolveArtifactTemplate("artifacts/a.html", undefined, "report")).toBe("report");
  });

  it.each([
    ["artifacts/dashboard-kpi.html"],
    ["artifacts/übersicht-bericht.html"],
    ["artifacts/ダッシュボード.html"],
    ["artifacts/отчёт-панель.html"]
  ])("does not read the page name %s as a category", (rel) => {
    expect(resolveArtifactTemplate(rel, undefined)).toBe("html");
  });

  it("falls back to the file type for non-HTML files", () => {
    expect(resolveArtifactTemplate("artifacts/plan.pptx", undefined)).toBe("presentation");
    expect(resolveArtifactTemplate("artifacts/blob", undefined)).toBe("file");
  });
});

describe("inferArtifactTitle", () => {
  const titleOf = (content: string) =>
    inferArtifactTitle("artifacts/plan.html", content, undefined);

  it("takes the title, else the words of the first heading", () => {
    expect(titleOf("<title lang='en'> Garden plan </title><h1>Beds</h1>")).toBe("Garden plan");
    expect(titleOf('<title></title><h1 class="big">Spring <em>beds</em></h1>')).toBe("Spring beds");
  });

  it("reads many unclosed title and heading tags in linear time", () => {
    const start = performance.now();
    titleOf("<title".repeat(40_000));
    titleOf("<h1>".repeat(60_000));
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
