import { describe, expect, it } from "vitest";

import { parseEditSelector } from "../tools/artifact/design-edit-selector.js";
import { documentParts, parseHtmlTree } from "./html-tree.js";
import {
  allElements,
  selectElements,
  visibleTextNodes
} from "../tools/artifact/design-html-select.js";

function pick(html: string, selector: string): string[] {
  const compounds = parseEditSelector(selector);
  if (!compounds) throw new Error(`selector refused: ${selector}`);
  return selectElements(parseHtmlTree(html), compounds).map((el) =>
    html.slice(el.contentStart, el.contentEnd).trim()
  );
}

describe("design html tree", () => {
  it("counts nth-of-type the way a browser does for a page without html, head or body tags", () => {
    const html = "<title>T</title><p>one<p>two<div>box</div><p>three";
    expect(pick(html, "body > p:nth-of-type(2)")).toEqual(["two"]);
    expect(pick(html, "body > p:nth-of-type(3)")).toEqual(["three"]);
    expect(pick(html, "head > title")).toEqual(["T"]);
  });

  it("inserts the tbody a browser adds and closes list items and cells implicitly", () => {
    const html =
      "<html><body><table><tr><td>a<td>b<tr><td>c</table><ul><li>x<li>y</ul></body></html>";
    expect(pick(html, "body > table > tbody > tr:nth-of-type(2) > td")).toEqual(["c"]);
    expect(pick(html, "td:nth-of-type(2)")).toEqual(["b"]);
    expect(pick(html, "ul > li:nth-child(2)")).toEqual(["y"]);
  });

  it("keeps markup characters inside script and style as text, not elements", () => {
    const html =
      "<html><head><style>a > b { }</style><script>if (a < b) { x = '<p>' }</script></head><body><p>real</p></body></html>";
    expect(pick(html, "body > p")).toEqual(["real"]);
    expect(pick(html, "p")).toEqual(["real"]);
  });

  it("skips comments and finds ids, classes and descendants", () => {
    const html =
      '<body><!-- <p id="ghost">no</p> --><section id="hero-1"><div class="a b"><p>deep</p></div></section></body>';
    expect(pick(html, "#hero-1 p")).toEqual(["deep"]);
    expect(pick(html, "div.b > p")).toEqual(["deep"]);
    expect(pick(html, "#ghost")).toEqual([]);
  });

  it("resolves escaped identifiers", () => {
    const html = '<body><div id="1st"><p>x</p></div></body>';
    expect(pick(html, "#\\31 st > p")).toEqual(["x"]);
  });

  it("keeps quoted > inside attributes within the tag", () => {
    const html = '<body><a title="a > b" href="#">link</a></body>';
    expect(pick(html, "a")).toEqual(["link"]);
  });

  it("keeps every element offset exact after text that changes length when lowercased", () => {
    const dotted = "İSTANBUL İZMİR İÇİN İŞ İLETİŞİM İÇİN ".repeat(2);
    for (const raw of ["script", "style", "title", "textarea"]) {
      const html = `<html><head><title>x</title></head><body><h1>${dotted}</h1><${raw.toUpperCase()}>a</${raw.toUpperCase()}><p>one</p><p>two</p></body></html>`;
      for (const el of allElements(parseHtmlTree(html))) {
        if (el.start < el.contentStart) {
          expect(html.slice(el.start, el.start + 1 + el.tag.length).toLowerCase()).toBe(
            `<${el.tag}`
          );
        }
        if (el.contentEnd > el.contentStart && el.tag !== "html" && el.tag !== "body") {
          expect(html.slice(el.contentEnd, el.contentEnd + 2 + el.tag.length).toLowerCase()).toBe(
            `</${el.tag}`
          );
        }
      }
      expect(pick(html, "body > p:nth-of-type(2)")).toEqual(["two"]);
    }
  });

  it("ends a raw-text element at its own end tag in any letter case", () => {
    const html = "<body><SCRIPT>var s = '</scripty>';</Script ><p>after</p></body>";
    expect(pick(html, "body > p")).toEqual(["after"]);
    expect(pick(html, "script")).toEqual(["var s = '</scripty>';"]);
  });

  it("leaves the content of a template out of the tree and out of the visible text", () => {
    const html =
      '<body><template><p id="a">T</p><template><p>inner</p></template><p>T2</p></template><p id="a">Real</p></body>';
    expect(pick(html, "#a")).toEqual(["Real"]);
    expect(pick(html, "body > p")).toEqual(["Real"]);
    const texts = visibleTextNodes(parseHtmlTree(html)).map((t) => html.slice(t.start, t.end));
    expect(texts).toEqual(["Real"]);
  });
});

describe("documentParts", () => {
  it("finds a written head and body, and ignores a head close inside a script", () => {
    const html =
      '<html><head><script>var a = "</head>";</script></head><body><p>x</p></body></html>';
    const { head, body } = documentParts(html);
    expect(html.slice(head!.contentEnd)).toMatch(/^<\/head><body>/);
    expect(html.slice(body!.contentStart)).toMatch(/^<p>x<\/p>/);
  });

  it("implies a body for a fragment and no head", () => {
    const { head, body } = documentParts("<div>x</div>");
    expect(head).toBeNull();
    expect(body?.contentStart).toBe(0);
  });
});

describe("raw text elements", () => {
  it("end at their own end tag in any case, not at another tag's or a longer name's", () => {
    const html = "<script>a</style></scripts></SCRIPT ><p>after</p>";
    const paragraph = allElements(parseHtmlTree(html)).find((el) => el.tag === "p");
    expect(paragraph?.start).toBe(html.indexOf("<p>"));
  });
});
