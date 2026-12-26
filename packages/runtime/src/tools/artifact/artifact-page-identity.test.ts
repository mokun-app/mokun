import { describe, expect, it } from "vitest";
import { resolveArtifactTemplate } from "./artifact-page-identity.js";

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
