import { describe, expect, it } from "vitest";

import { linkSystemStylesheet } from "./design-system-page-link.js";

const LINK = '<link rel="stylesheet" href="design-system/tokens.css">';

describe("linkSystemStylesheet", () => {
  it("puts the link before the first style of the head", () => {
    const html =
      "<!doctype html><html><head><meta charset=utf-8><style>a{}</style></head><body></body></html>";
    expect(linkSystemStylesheet(html, "tokens.css")).toBe(
      `<!doctype html><html><head><meta charset=utf-8>${LINK}\n<style>a{}</style></head><body></body></html>`
    );
  });

  it("ends the head when it holds no style, even if the body has one", () => {
    const html = "<html><head><title>t</title></head><body><style>b{}</style></body></html>";
    expect(linkSystemStylesheet(html, "tokens.css")).toBe(
      `<html><head><title>t</title>${LINK}\n</head><body><style>b{}</style></body></html>`
    );
  });

  it("falls back to the opening tag, then to the top of a fragment", () => {
    expect(linkSystemStylesheet("<html><body>x</body></html>", "tokens.css")).toBe(
      `<html>${LINK}\n<body>x</body></html>`
    );
    expect(linkSystemStylesheet("<p>x</p>", "tokens.css")).toBe(`${LINK}\n<p>x</p>`);
  });

  it("is idempotent and sees an existing link in any spelling", () => {
    const html = `<head><link href="./design-system/tokens.css" rel="stylesheet"></head>`;
    expect(linkSystemStylesheet(html, "tokens.css")).toBe(html);
    const once = linkSystemStylesheet("<head><style></style></head>", "tokens.css");
    expect(linkSystemStylesheet(once, "tokens.css")).toBe(once);
  });
});
