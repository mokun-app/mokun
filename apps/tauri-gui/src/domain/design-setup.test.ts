import { describe, expect, it } from "vitest";
import {
  EMPTY_DESIGN_SETUP,
  isUnknownMethod,
  normalizedRepositoryUrl,
  normalizedSourceUrl,
  normalizedWebsiteUrl,
  readCreatedSetup,
  setupFields,
  withRepository,
  withWebsite
} from "./design-setup.js";

describe("design system setup", () => {
  it("reads repository links as typed", () => {
    expect(normalizedRepositoryUrl("https://github.com/acme/ui")).toBe(
      "https://github.com/acme/ui"
    );
    expect(normalizedRepositoryUrl("acme/ui")).toBe("https://github.com/acme/ui");
    expect(normalizedRepositoryUrl("git@github.com:acme/ui.git")).toBe(
      "git@github.com:acme/ui.git"
    );
    expect(normalizedRepositoryUrl("https://github.com/acme")).toBe(null);
    expect(normalizedRepositoryUrl("ftp://host/a/b")).toBe(null);
    expect(normalizedRepositoryUrl("acme ui")).toBe(null);
    expect(normalizedRepositoryUrl("../etc")).toBe(null);
  });

  it("adds a link once and leaves empty fields out of the request", () => {
    const once = withRepository(EMPTY_DESIGN_SETUP, "acme/ui")!;
    expect(withRepository(once, "https://github.com/acme/ui")).toBe(once);
    expect(withRepository(once, "nope")).toBe(null);
    expect(setupFields({ ...once, name: "  Acme ", blurb: " ", notes: "Warm" })).toEqual({
      name: "Acme",
      notes: "Warm",
      githubUrls: ["https://github.com/acme/ui"]
    });
  });

  it("reads website addresses: https only, a GitHub address is not a site", () => {
    expect(normalizedWebsiteUrl("https://example.com")).toBe("https://example.com/");
    expect(normalizedWebsiteUrl(" https://brand.example.org/pricing?x=1 ")).toBe(
      "https://brand.example.org/pricing?x=1"
    );
    expect(normalizedWebsiteUrl("example.com/pricing")).toBe("https://example.com/pricing");
    expect(normalizedWebsiteUrl("http://example.com")).toBe(null);
    expect(normalizedWebsiteUrl("ftp://example.com")).toBe(null);
    expect(normalizedWebsiteUrl("https://localhost")).toBe(null);
    expect(normalizedWebsiteUrl("https://user:pw@example.com")).toBe(null);
    expect(normalizedWebsiteUrl("https://github.com/acme/ui")).toBe(null);
    expect(normalizedWebsiteUrl("acme/ui")).toBe(null);
    expect(normalizedWebsiteUrl("two words.com")).toBe(null);
    expect(normalizedWebsiteUrl("")).toBe(null);
  });

  it("lists several websites once each and sends them as urls", () => {
    const one = withWebsite(EMPTY_DESIGN_SETUP, "example.com")!;
    const two = withWebsite(one, "https://example.org/about")!;
    expect(withWebsite(two, "https://example.com/")).toBe(two);
    expect(withWebsite(two, "http://insecure.example")).toBe(null);
    expect(setupFields({ ...two, name: "Acme" })).toEqual({
      name: "Acme",
      urls: ["https://example.com/", "https://example.org/about"]
    });
    expect(setupFields({ ...EMPTY_DESIGN_SETUP, name: "Acme" })).not.toHaveProperty("urls");
  });

  it("tells a repository from a website where one link field takes both", () => {
    expect(normalizedSourceUrl("acme/ui")).toEqual({
      kind: "repository",
      url: "https://github.com/acme/ui"
    });
    expect(normalizedSourceUrl("https://github.com/acme/ui/tree/main")).toEqual({
      kind: "repository",
      url: "https://github.com/acme/ui/tree/main"
    });
    expect(normalizedSourceUrl("https://brand.example.com/")).toEqual({
      kind: "website",
      url: "https://brand.example.com/"
    });
    expect(normalizedSourceUrl("git@github.com:acme/ui.git")?.kind).toBe("repository");
    expect(normalizedSourceUrl("not a link")).toBe(null);
  });

  it("knows an unknown method by its reason, else by the older runtime's text", () => {
    expect(isUnknownMethod({ error: "Gibt es nicht", reason: "unknown_action" })).toBe(true);
    expect(isUnknownMethod({ error: "Unknown action: createDesignSystemSetupProject" })).toBe(true);
    expect(isUnknownMethod({ error: { message: "Unknown action" } })).toBe(false);
    expect(isUnknownMethod({ error: "No space left", reason: "session_not_open" })).toBe(false);
  });
});

describe("readCreatedSetup", () => {
  it("reads the host-created project and its warnings", () => {
    expect(
      readCreatedSetup({
        success: true,
        project: { id: "p1", brief: "Build Acme" },
        warnings: ["x", 3]
      })
    ).toEqual({ projectId: "p1", warnings: ["x"] });
    expect(readCreatedSetup({ success: true, project: { id: "p1" } })).toEqual({
      projectId: "p1",
      warnings: []
    });
    expect(readCreatedSetup({ success: true })).toBe(null);
    expect(readCreatedSetup({ success: false, project: { id: "p1" } })).toBe(null);
  });
});
