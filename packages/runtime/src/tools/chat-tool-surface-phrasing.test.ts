/**
 * The chat builtin surface is fixed: wording (EN, DE, unrelated) never decides
 * which tools exist, so every phrasing must see the same complete surface.
 */

import { describe, expect, it } from "vitest";
import { resolveChatToolSurface } from "./chat-tool-profiles.js";

const PHRASINGS = [
  "research the latest widget kits online",
  "recherchiere online zu Widget Kits",
  "hello there, how are you?",
  "Bitte erstelle ein Word-Dokument mit einer kurzen Zusammenfassung",
  "Create a PowerPoint presentation with five slides about widget kits",
  "Erstelle eine Präsentation mit fünf Folien zum Thema Widget Kits"
];

describe("fixed chat surface across phrasings", () => {
  it("offers web, Word and PowerPoint tools for every phrasing", () => {
    const surface = resolveChatToolSurface();
    for (const phrasing of PHRASINGS) {
      // The surface takes no query at all — pin that it cannot drift per phrasing.
      expect(resolveChatToolSurface(), phrasing).toEqual(surface);
    }
    for (const name of ["web_search", "web_fetch", "create_document", "create_presentation"]) {
      expect(surface, name).toContain(name);
    }
  });
});
