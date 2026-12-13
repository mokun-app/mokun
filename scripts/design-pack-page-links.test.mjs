import { describe, expect, it } from "vitest";

import { withPageLinks } from "./design-pack-page-links.mjs";
import { templateRoleFindings } from "./design-pack-template-roles.mjs";

const page = (body, head = "<style>body{margin:0}</style>") =>
  `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

describe("withPageLinks", () => {
  it("adds the link defaults ahead of the page's first style when it has a link", () => {
    const out = withPageLinks(page('<p><a href="/x">x</a></p>'));
    expect(out.indexOf("--mokun-link")).toBeLessThan(out.indexOf("body{margin:0}"));
    expect(out).toContain("a:link{color:var(--mokun-link,LinkText)}");
    expect(out).toContain("a:visited{color:var(--mokun-link,VisitedText)}");
    expect(out).toContain("--design-system:initial");
    expect(templateRoleFindings(out)).toEqual([]);
  });

  it("leaves a page without a link, an anchor without href and a second pass alone", () => {
    const none = page('<a name="top">t</a><p>no link</p>');
    expect(withPageLinks(none)).toBe(none);
    const once = withPageLinks(page('<a href="#a">a</a>'));
    expect(withPageLinks(once)).toBe(once);
  });

  it("puts the style in the head of a page that has none", () => {
    const out = withPageLinks(page('<a href="#a">a</a>', "<title>t</title>"));
    expect(out.indexOf("<style>")).toBeGreaterThan(out.indexOf("<title>"));
    expect(out.indexOf("<style>")).toBeLessThan(out.indexOf("</head>"));
  });
});
