import { describe, expect, it } from "vitest";

import { CHAT_SURFACE_ARTIFACT_TOOL_SET } from "../agent/artifact-tool-names.js";
import { type PickedElementSurface } from "../tools/browser-pane/browser-pane-pick-reference.js";
import { parsePickedElement } from "../tools/browser-pane/browser-pane-picked-element.js";
import { CHAT_TOOL_GROUP_MEMBERS } from "../tools/chat-tool-groups.js";
import { isToolAllowedForClientProfile } from "../tools/chat-tool-surface.js";
import { readDeckSlideNotes } from "../tools/artifact/design-deck-notes.js";
import {
  budgetSelection,
  selectionScope,
  selectionSlides,
  sourceOuterHtml
} from "./design-selection-context.js";

const deck = [
  "<html><body>",
  '<div data-deck data-slide-class="on">',
  '<section data-slide data-slide-id="intro"><h1>Hello</h1><p>One</p></section>',
  '<section data-slide class="on"><h2>Numbers</h2><p>Two</p><p>Three</p></section>',
  "</div>",
  "<footer><p>Outside</p></footer>",
  "</body></html>"
].join("\n");

describe("selection slides", () => {
  it("names the enclosing slide by position, id and hash", () => {
    const notes = readDeckSlideNotes(deck);
    expect(selectionSlides(deck, ["div > section:nth-of-type(1) > p"])).toEqual([
      { index: 0, id: "intro", hash: notes[0]!.hash }
    ]);
    expect(selectionSlides(deck, ["div > section:nth-of-type(2)"])).toEqual([
      { index: 1, id: "", hash: notes[1]!.hash }
    ]);
  });

  it("lists each slide of a selection once, in order, and changes the hash with the markup", () => {
    const both = selectionSlides(deck, [
      "section:nth-of-type(2) > p:nth-of-type(2)",
      "section:nth-of-type(2) > p:nth-of-type(1)",
      "section:nth-of-type(1) > p"
    ]);
    expect(both.map((slide) => slide.index)).toEqual([0, 1]);
    const edited = selectionSlides(deck.replace("<p>One</p>", "<p>Uno</p>"), [
      "section:nth-of-type(1) > p"
    ]);
    expect(edited[0]!.hash).not.toBe(both[0]!.hash);
  });

  it("names no slide outside the stage or on a page without one", () => {
    expect(selectionSlides(deck, ["footer > p"])).toEqual([]);
    expect(selectionSlides(page, ["main > p:nth-of-type(1)"])).toEqual([]);
    expect(selectionSlides(deck, ["section:nth-of-type(9)"])).toEqual([]);
  });
});

const page = [
  "<html><body>",
  '<main id="m">',
  "<p>One</p><p>Two <b>bold</b></p>",
  '<img src="a.png"><ul><li>a<li>b</ul>',
  "</main></body></html>"
].join("\n");

function element(nth: number, html = "<p>live</p>") {
  return parsePickedElement({
    tag: "p",
    classes: [],
    attributes: {},
    text: "text ".repeat(100),
    html,
    rect: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 100, height: 100 },
    path: [
      { tag: "p", nthOfType: nth, ofType: 2 },
      { tag: "main", id: "m", idUnique: true, nthOfType: 1, ofType: 1 }
    ]
  })!;
}

describe("selection context", () => {
  it("reads an element's markup from the page file, void and optional-end elements included", () => {
    expect(sourceOuterHtml(page, "#m > p:nth-of-type(2)")).toBe("<p>Two <b>bold</b></p>");
    expect(sourceOuterHtml(page, "#m > img")).toBe('<img src="a.png">');
    expect(sourceOuterHtml(page, "#m > ul > li:nth-of-type(1)")).toBe("<li>a");
    expect(sourceOuterHtml(page, "#nope")).toBeNull();
    expect(sourceOuterHtml(page, "p")).toBeNull();
  });

  it("keeps the live markup when the page file does not hold the element", () => {
    const [kept] = budgetSelection([element(1, "<p>live</p>")], null);
    expect(kept).toMatchObject({ html: "<p>live</p>" });
    expect(kept).not.toHaveProperty("htmlFromSource");
    const [fromFile] = budgetSelection([element(1)], page);
    expect(fromFile).toMatchObject({ html: "<p>One</p>", htmlFromSource: true });
  });

  it("gives each element its share of the window, smaller on a small window", () => {
    const many = Array.from({ length: 8 }, () => element(1));
    const wide = budgetSelection(many, page);
    const small = budgetSelection(many, page, 4096);
    expect(wide[0]!.text.length).toBeGreaterThan(small[0]!.text.length);
    expect(small[0]).toMatchObject({ textTruncated: true });
    expect(budgetSelection([element(1)], page)[0]!.text.length).toBeGreaterThan(
      wide[0]!.text.length
    );
  });

  it("names for a surface only tools that surface offers", () => {
    const named = (surface: PickedElementSurface): string[] =>
      [...(selectionScope(surface, 1) ?? "").matchAll(/`([a-z_]+)`/g)].map((m) => m[1]!);
    const offered: Record<string, (tool: string) => boolean> = {
      // The Design tab: any output type's profile; a plain chat: the default one.
      "design-preview": (tool) => isToolAllowedForClientProfile("design-project:deck", tool),
      canvas: (tool) => isToolAllowedForClientProfile("default", tool),
      // The code surface keeps the workspace writers; the HTML artifact tools are chat-only.
      "code-viewer": (tool) =>
        CHAT_TOOL_GROUP_MEMBERS.files.includes(tool) && !CHAT_SURFACE_ARTIFACT_TOOL_SET.has(tool)
    };
    for (const surface of ["design-preview", "canvas", "code-viewer"] as const) {
      const tools = named(surface);
      expect(tools.length, surface).toBeGreaterThan(0);
      for (const tool of tools) expect(offered[surface]!(tool), `${surface} ${tool}`).toBe(true);
    }
    expect(named("code-viewer")).toEqual(["workspace_replace"]);
    expect(named("canvas")).toEqual(["artifact", "workspace_replace"]);
    expect(selectionScope("browser-pane", 1)).toBeUndefined();
  });
});
