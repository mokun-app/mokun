/**
 * The page script that lists the `@font-face` faces of the families a deck's
 * text uses (`deck-font-collect.ts`): every face with its weight range, style,
 * unicode-range and resolved source URLs, and whether the browser loaded it
 * (`document.fonts`). Stylesheets the page may not read (cross-origin) are
 * returned as hrefs; the host fetches their text and calls the script again
 * with it, parsed in a constructed sheet. Plain JS on purpose: it runs in the
 * page, where a transpiler's helpers do not exist.
 */

import type { DeckFontFace } from "./deck-font-plan.js";

export interface DeckFontFacesArgs {
  families: string[];
  /** Text of stylesheets the page could not read, with the address they came from. */
  sheets: Array<{ href: string; text: string }>;
}

export interface DeckFontFacesResult {
  faces: DeckFontFace[];
  /** Addresses of stylesheets (and their imports) the page could not read. */
  unreadable: string[];
  origin: string;
  userAgent: string;
}

export const DECK_FONT_FACES_SCRIPT = String.raw`(function (args) {
  const unquote = (text) => text.trim().replace(/^["']|["']$/g, "");
  const norm = (text) => unquote(text).toLowerCase();
  const wanted = new Set(args.families.map(norm));
  const KEYWORDS = { normal: 400, bold: 700 };
  const weightRange = (value) => {
    const parts = String(value || "normal").trim().split(/\s+/)
      .map((part) => KEYWORDS[part] || parseFloat(part) || 400);
    return [Math.min(...parts), Math.max(...parts)];
  };
  const unicodeRanges = (value) => String(value || "U+0-10FFFF").split(",").map((part) => {
    const match = /^\s*U\+([0-9a-f?]+)(?:-([0-9a-f]+))?\s*$/i.exec(part);
    if (!match) return null;
    if (match[1].includes("?")) {
      return [parseInt(match[1].replace(/\?/g, "0"), 16), parseInt(match[1].replace(/\?/g, "f"), 16)];
    }
    const low = parseInt(match[1], 16);
    return [low, match[2] ? parseInt(match[2], 16) : low];
  }).filter(Boolean);
  const styleOf = (value) => String(value || "normal").trim().split(/\s+/)[0];
  const keyOf = (family, style, weight, unicode) =>
    norm(family) + "|" + styleOf(style) + "|" + weightRange(weight).join("-") + "|" +
    unicodeRanges(unicode).map((range) => range.join("-")).join(",");

  const loaded = new Set();
  for (const face of document.fonts) {
    if (face.status === "loaded") loaded.add(keyOf(face.family, face.style, face.weight, face.unicodeRange));
  }

  const faces = [];
  const unreadable = [];
  const SOURCE = /url\(\s*(["']?)(.*?)\1\s*\)(?:\s*format\(\s*(["']?)([^"')]*)\3\s*\))?/g;

  const addFace = (rule, base) => {
    const declared = rule.style;
    const family = unquote(declared.getPropertyValue("font-family"));
    if (!wanted.has(norm(family))) return;
    const style = declared.getPropertyValue("font-style");
    const weight = declared.getPropertyValue("font-weight");
    const unicode = declared.getPropertyValue("unicode-range");
    const urls = [];
    for (const match of declared.getPropertyValue("src").matchAll(SOURCE)) {
      try { urls.push({ url: new URL(match[2], base).href, format: match[4] || "" }); } catch (error) { /* unresolvable address: skipped */ }
    }
    const range = weightRange(weight);
    faces.push({
      family, style: styleOf(style), weightMin: range[0], weightMax: range[1],
      ranges: unicodeRanges(unicode), urls, loaded: loaded.has(keyOf(family, style, weight, unicode))
    });
  };

  const walk = (rules, base) => {
    for (const rule of rules) {
      if (rule.type === CSSRule.FONT_FACE_RULE) addFace(rule, base);
      else if (rule.type === CSSRule.IMPORT_RULE) { if (rule.styleSheet) readSheet(rule.styleSheet); }
      else if (rule.cssRules) walk(rule.cssRules, base);
    }
  };
  const readSheet = (sheet) => {
    let rules;
    try { rules = sheet.cssRules; } catch (error) {
      if (sheet.href) unreadable.push(sheet.href);
      return;
    }
    walk(rules, sheet.href || document.baseURI);
  };

  for (const sheet of document.styleSheets) readSheet(sheet);
  for (const extra of args.sheets) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(extra.text);
    walk(sheet.cssRules, extra.href);
    for (const match of extra.text.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/g)) {
      try { unreadable.push(new URL(match[1], extra.href).href); } catch (error) { /* unresolvable import: skipped */ }
    }
  }
  return { faces, unreadable, origin: location.origin, userAgent: navigator.userAgent };
})`;
