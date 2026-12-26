import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { designSystemApplies, hasChatProjectDesignSystem } from "./design-project-fact.js";
import {
  pageMedium,
  readDesignProjectFact,
  resolvePageMedium
} from "../tools/artifact/page-medium.js";

const SESSION = "35d76c35-ca04-4e06-b60e-e89c676d9476";

function project(design: unknown): { root: string; chat: string } {
  const root = makeTempDirSync("mokun-design-fact-");
  const chat = path.join(root, "chats", SESSION);
  mkdirSync(chat, { recursive: true });
  writeFileSync(path.join(root, ".mokun-chat-project.json"), JSON.stringify({ id: "p", design }));
  return { root, chat };
}

describe("readDesignProjectFact", () => {
  it("reads the project's design fact from a chat session root", () => {
    const { root, chat } = project({ outputType: "app_mockup", template: "mobile-app" });
    expect(readDesignProjectFact(chat)).toEqual({
      outputType: "app_mockup",
      template: "mobile-app"
    });
    expect(readDesignProjectFact(root)).toEqual({
      outputType: "app_mockup",
      template: "mobile-app"
    });
  });

  it("is null for a plain chat project, a folder without a manifest and a broken manifest", () => {
    expect(readDesignProjectFact(project(null).chat)).toBeNull();
    expect(readDesignProjectFact(makeTempDirSync("mokun-design-fact-"))).toBeNull();
    const { root, chat } = project({ outputType: "deck" });
    writeFileSync(path.join(root, ".mokun-chat-project.json"), "{ not json");
    expect(readDesignProjectFact(chat)).toBeNull();
  });
});

describe("hasChatProjectDesignSystem / designSystemApplies", () => {
  it("is true for a chat project whose root holds a non-empty DESIGN.md", () => {
    const plain = project(null);
    expect(hasChatProjectDesignSystem(plain.chat)).toBe(false);
    expect(designSystemApplies(plain.chat)).toBe(false);
    writeFileSync(path.join(plain.root, "DESIGN.md"), "  \n");
    expect(hasChatProjectDesignSystem(plain.chat)).toBe(false);
    writeFileSync(path.join(plain.root, "DESIGN.md"), "# Brand\n");
    expect(hasChatProjectDesignSystem(plain.chat)).toBe(true);
    expect(hasChatProjectDesignSystem(plain.root)).toBe(true);
    expect(designSystemApplies(plain.chat)).toBe(true);
  });

  it("applies to a design project without a DESIGN.md yet", () => {
    const { chat } = project({ outputType: "deck" });
    expect(hasChatProjectDesignSystem(chat)).toBe(false);
    expect(designSystemApplies(chat)).toBe(true);
  });

  it("is false in a code workspace, whatever DESIGN.md and design-system/ sit in its root", () => {
    const repo = makeTempDirSync("mokun-design-fact-");
    writeFileSync(path.join(repo, "DESIGN.md"), "# Repo docs\n");
    mkdirSync(path.join(repo, "design-system"));
    writeFileSync(path.join(repo, "design-system", "tokens.css"), ":root{--bg:#fff}");
    expect(hasChatProjectDesignSystem(repo)).toBe(false);
    expect(designSystemApplies(repo)).toBe(false);
  });
});

describe("pageMedium", () => {
  const page = (medium: string | null): string =>
    `<!doctype html><html${medium === null ? "" : ` data-mokun-medium="${medium}"`} lang="en"><body></body></html>`;

  function artifact(where: { chat: string }, medium?: string): string {
    const abs = path.join(where.chat, "artifacts", "a", "a.html");
    mkdirSync(path.join(path.dirname(abs), ".mokun"), { recursive: true });
    if (medium)
      writeFileSync(
        path.join(path.dirname(abs), ".mokun", "a.html.artifact.json"),
        JSON.stringify({ medium })
      );
    return abs;
  }

  it("reads a page's marker, and null for none, an unknown value or auto", () => {
    const plain = project(null);
    const abs = artifact(plain);
    expect(pageMedium(plain.chat, abs, page("deck"))).toBe("deck");
    expect(pageMedium(plain.chat, abs, page("html_email"))).toBe("html_email");
    expect(pageMedium(plain.chat, abs, page(null))).toBeNull();
    expect(pageMedium(plain.chat, abs, page("banana"))).toBeNull();
    expect(pageMedium(plain.chat, abs, page("auto"))).toBeNull();
    expect(pageMedium(plain.chat, abs, "")).toBeNull();
  });

  it("lets the manifest outrank the marker", () => {
    const plain = project(null);
    const abs = artifact(plain, "document");
    expect(pageMedium(plain.chat, abs, page("deck"))).toBe("document");
    expect(pageMedium(plain.chat, abs, page(null))).toBe("document");
    const noisy = artifact(project(null), "auto");
    expect(pageMedium(plain.chat, noisy, page(null))).toBeNull();
  });

  it("gives a Design project's output type first, and auto the page's own medium", () => {
    const deck = project({ outputType: "deck" });
    expect(pageMedium(deck.chat, artifact(deck, "website"), page("document"))).toBe("deck");
    const auto = project({ outputType: "auto" });
    expect(pageMedium(auto.chat, artifact(auto), page(null))).toBe("auto");
    expect(pageMedium(auto.chat, artifact(auto), page("website"))).toBe("website");
    expect(pageMedium(auto.chat, artifact(auto, "document"), page("website"))).toBe("document");
  });

  it("is the same medium for the same page in either place", () => {
    const html = page("deck");
    expect(resolvePageMedium(null, "deck")).toBe("deck");
    expect(resolvePageMedium({ outputType: "deck" }, null)).toBe("deck");
    expect(pageMedium(project(null).chat, "/nowhere/a.html", html)).toBe("deck");
  });
});
