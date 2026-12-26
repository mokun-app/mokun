import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  listChatArtifactPreviews,
  listProjectArtifactPreviews,
  newestArtifactPreviewPage,
  readHtmlTitle
} from "./chat-artifact-previews.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";

function write(file: string, text: string, mtime?: number): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  if (mtime) utimesSync(file, mtime, mtime);
}

describe("listChatArtifactPreviews", () => {
  it("groups HTML pages by artifact folder, newest folder first, variants in name order", () => {
    const root = makeTempDirSync("mokun-previews-");
    const artifacts = path.join(chatSessionRoot(root, "sess-a"), "artifacts");
    write(path.join(artifacts, "onboarding", "b-bold.html"), "<title>B · Bold</title>", 2_000);
    write(path.join(artifacts, "onboarding", "a-calm.html"), "<title>A · Calm</title>", 1_000);
    write(path.join(artifacts, "onboarding", "notes.md"), "# not previewable", 3_000);
    write(path.join(artifacts, "onboarding", ".mokun", "x.html"), "<title>hidden</title>", 9_000);
    write(path.join(artifacts, "deck", "deck.html"), "<html>no title</html>", 500);
    write(path.join(artifacts, "loose.HTML"), "<title>Loose</title>", 100);

    const { units } = listChatArtifactPreviews(root, "sess-a");
    expect(units.map((u) => u.unit)).toEqual([
      "artifacts/onboarding",
      "artifacts/deck",
      "artifacts/loose.HTML"
    ]);
    expect(units[0]!.pages.map((p) => [p.ref, p.title])).toEqual([
      ["artifacts/onboarding/a-calm.html", "A · Calm"],
      ["artifacts/onboarding/b-bold.html", "B · Bold"]
    ]);
    expect(units[1]!.pages[0]!.title).toBeUndefined();
    expect(listChatArtifactPreviews(root, "sess-b").units).toEqual([]);
  });

  it("stamps a page with the design-system copies next to it, so a system switch reloads its preview", () => {
    const root = makeTempDirSync("mokun-previews-system-copies-");
    const artifacts = path.join(chatSessionRoot(root, "sess-a"), "artifacts");
    write(path.join(artifacts, "deck", "index.html"), "<title>Deck</title>", 1_000);
    write(path.join(artifacts, "deck", "design-system", "tokens.css"), ":root{--ink:#111}", 2_000);
    write(path.join(artifacts, "deck", "design-system", "fonts", "a.woff2"), "font", 3_000);
    write(path.join(artifacts, "plain", "index.html"), "<title>Plain</title>", 1_500);

    const pageOf = (unit: string) =>
      listChatArtifactPreviews(root, "sess-a").units.find((u) => u.unit === unit)?.pages[0];
    expect(pageOf("artifacts/deck")?.modifiedAt).toBe(3_000_000);
    expect(pageOf("artifacts/plain")?.modifiedAt).toBe(1_500_000);
  });

  it("lists a unit's shallowest pages as variants, and never a package folder's", () => {
    const root = makeTempDirSync("mokun-previews-depth-");
    const artifacts = path.join(chatSessionRoot(root, "sess-a"), "artifacts");
    write(path.join(artifacts, "site", "index.html"), "<title>Home</title>", 2_000);
    write(path.join(artifacts, "site", "about", "index.html"), "<title>About</title>", 2_000);
    write(path.join(artifacts, "site", "node_modules", "lib", "demo.html"), "<title>Lib</title>");
    write(path.join(artifacts, "brand", "specimen", "index.html"), "<title>Specimen</title>");

    const { units } = listChatArtifactPreviews(root, "sess-a");
    const refs = (unit: string) =>
      units.find((u) => u.unit === unit)?.pages.map((p) => p.ref) ?? [];
    expect(refs("artifacts/site")).toEqual(["artifacts/site/index.html"]);
    expect(refs("artifacts/brand")).toEqual(["artifacts/brand/specimen/index.html"]);
  });

  it("offers slides (pptx) only for a deck: a deck stage page or a deck project", () => {
    const root = makeTempDirSync("mokun-previews-exports-");
    const artifacts = path.join(chatSessionRoot(root, "sess-a"), "artifacts");
    write(path.join(artifacts, "site", "index.html"), "<title>Site</title><main>x</main>");
    write(
      path.join(artifacts, "talk", "index.html"),
      "<title>Talk</title><div data-deck><section data-slide>1</section></div>"
    );
    const exportsOf = (unit: string) =>
      listChatArtifactPreviews(root, "sess-a").units.find((u) => u.unit === unit)?.exports;
    expect(exportsOf("artifacts/site")).toEqual(["pdf", "png", "html", "zip"]);
    expect(exportsOf("artifacts/talk")).toContain("pptx");

    // A deck project: every page exports slides (decks written before the stage).
    writeFileSync(
      path.join(root, ".mokun-chat-project.json"),
      JSON.stringify({ design: { outputType: "deck" } })
    );
    expect(exportsOf("artifacts/site")).toContain("pptx");
  });

  it("names what a folder is: a deck, a film or plain pages", () => {
    const root = makeTempDirSync("mokun-previews-kind-");
    const artifacts = path.join(chatSessionRoot(root, "sess-a"), "artifacts");
    write(path.join(artifacts, "site", "index.html"), "<title>Site</title><main>x</main>");
    write(
      path.join(artifacts, "talk", "index.html"),
      "<title>Talk</title><div data-deck><section data-slide>1</section></div>"
    );
    write(
      path.join(artifacts, "reel", "index.html"),
      '<html data-mokun-medium="animation"><title>Reel</title></html>'
    );
    const kindOf = (unit: string) =>
      listChatArtifactPreviews(root, "sess-a").units.find((u) => u.unit === unit)?.kind;
    expect(kindOf("artifacts/site")).toBe("page");
    expect(kindOf("artifacts/talk")).toBe("deck");
    expect(kindOf("artifacts/reel")).toBe("film");
  });

  it("offers slides for a page that declares a deck, by marker or manifest, outside a Design project", () => {
    const root = makeTempDirSync("mokun-previews-medium-");
    const artifacts = path.join(chatSessionRoot(root, "sess-a"), "artifacts");
    write(
      path.join(artifacts, "marked", "index.html"),
      '<html data-mokun-medium="deck"><title>Talk</title></html>'
    );
    write(path.join(artifacts, "recorded", "index.html"), "<title>Talk</title>");
    write(
      path.join(artifacts, "recorded", ".mokun", "index.html.artifact.json"),
      JSON.stringify({ medium: "deck" })
    );
    write(
      path.join(artifacts, "website", "index.html"),
      '<html data-mokun-medium="website"><title>Site</title></html>'
    );
    const exportsOf = (unit: string) =>
      listChatArtifactPreviews(root, "sess-a").units.find((u) => u.unit === unit)?.exports;
    expect(exportsOf("artifacts/marked")).toContain("pptx");
    expect(exportsOf("artifacts/recorded")).toContain("pptx");
    expect(exportsOf("artifacts/website")).toEqual(["pdf", "png", "html", "zip"]);
  });

  it("flags every HTML page of a chat for Open in Design, whatever its medium, outside a Design project", () => {
    const root = makeTempDirSync("mokun-previews-open-any-");
    const artifacts = path.join(chatSessionRoot(root, "sess-a"), "artifacts");
    write(
      path.join(artifacts, "marked", "index.html"),
      '<html data-mokun-medium="deck"><title>Talk</title></html>'
    );
    write(path.join(artifacts, "plain", "index.html"), "<title>Plain</title>");
    write(path.join(artifacts, "auto", "index.html"), '<html data-mokun-medium="auto"></html>');
    const pageOf = (unit: string) =>
      listChatArtifactPreviews(root, "sess-a").units.find((u) => u.unit === unit)!.pages[0]!;
    for (const unit of ["artifacts/marked", "artifacts/plain", "artifacts/auto"]) {
      expect(pageOf(unit)).toMatchObject({ canOpenInDesign: true });
    }

    const project = makeTempDirSync("mokun-previews-design-project-");
    write(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ id: "p", design: { outputType: "deck" } })
    );
    write(
      path.join(chatSessionRoot(project, "sess-a"), "artifacts", "talk", "index.html"),
      '<html data-mokun-medium="deck"><title>Talk</title></html>'
    );
    expect(listChatArtifactPreviews(project, "sess-a").units[0]!.pages[0]).not.toHaveProperty(
      "canOpenInDesign"
    );
  });

  it("names the page's design medium: declared outside a Design project, the project's inside one", () => {
    const root = makeTempDirSync("mokun-previews-medium-wire-");
    const artifacts = path.join(chatSessionRoot(root, "sess-a"), "artifacts");
    write(
      path.join(artifacts, "marked", "index.html"),
      '<html data-mokun-medium="deck"><title>Talk</title></html>'
    );
    write(path.join(artifacts, "plain", "index.html"), "<title>Plain</title>");
    const pageOf = (dir: string, unit: string) =>
      listChatArtifactPreviews(dir, "sess-a").units.find((u) => u.unit === unit)!.pages[0]!;
    expect(pageOf(root, "artifacts/marked").medium).toBe("deck");
    expect(pageOf(root, "artifacts/plain")).not.toHaveProperty("medium");

    const project = makeTempDirSync("mokun-previews-medium-wire-project-");
    write(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ id: "p", design: { outputType: "auto" } })
    );
    write(
      path.join(chatSessionRoot(project, "sess-a"), "artifacts", "plain", "index.html"),
      "<title>Plain</title>"
    );
    expect(pageOf(project, "artifacts/plain").medium).toBe("auto");
  });

  it("lists every chat of a project, each unit naming its chat, and finds the newest page", () => {
    const root = makeTempDirSync("mokun-project-previews-");
    write(path.join(chatSessionRoot(root, "sess-a"), "artifacts", "landing", "a.html"), "a", 1_000);
    write(path.join(chatSessionRoot(root, "sess-a"), "artifacts", "landing", "c.html"), "c", 3_000);
    write(path.join(chatSessionRoot(root, "sess-b"), "artifacts", "landing", "b.html"), "b", 2_000);
    mkdirSync(path.join(root, "chats", "not a session id!"), { recursive: true });

    const { units } = listProjectArtifactPreviews(root);
    expect(units.map((u) => [u.sessionId, u.unit])).toEqual([
      ["sess-a", "artifacts/landing"],
      ["sess-b", "artifacts/landing"]
    ]);
    // A variant written after A shows, not the first page by name.
    expect(newestArtifactPreviewPage(units)).toMatchObject({
      sessionId: "sess-a",
      page: { ref: "artifacts/landing/c.html" }
    });
    expect(listProjectArtifactPreviews(makeTempDirSync("mokun-empty-")).units).toEqual([]);
  });

  it("decodes entities and collapses whitespace in titles", () => {
    const file = path.join(makeTempDirSync("mokun-title-"), "p.html");
    write(file, "<head><title>\n  Caf&eacute; &amp; Bar &#8212; &#x41;\n</title>");
    expect(readHtmlTitle(file)).toBe("Caf&eacute; & Bar — A");
  });
});
