import { describe, expect, it } from "vitest";

import { findBalanceErrors } from "./structure-delimiters.js";

describe("findBalanceErrors on HTML", () => {
  it("accepts end tags HTML lets a page leave out", () => {
    const page = [
      "<!doctype html><html><head><title>Plan</title>",
      "<body><ul><li>one<li>two</ul>",
      "<p>first<p>second",
      "<table><tr><td>a<td>b<tr><td>c</table>",
      "<select><option>x<option>y</select>",
      "<dl><dt>term<dd>meaning</dl>"
    ].join("\n");
    expect(findBalanceErrors("index.html", page)).toEqual([]);
  });

  it("still names a tag closed in the wrong place", () => {
    const page = "<html><body>\n<div><span>x</div>\n</body></html>";
    expect(findBalanceErrors("index.html", page)).toEqual([
      "Line 2: closing </div> does not match <span> opened at line 2.",
      "Line 3: closing </body> does not match <div> opened at line 2."
    ]);
  });

  it("still names an element that needs its end tag and never gets it", () => {
    expect(findBalanceErrors("index.html", "<body><section><p>text</body>")).toEqual([
      "Line 1: closing </body> does not match <section> opened at line 1."
    ]);
    expect(findBalanceErrors("index.html", "<main><div>text")).toEqual([
      "Unclosed <div> tag opened at line 1.",
      "Unclosed <main> tag opened at line 1."
    ]);
  });

  it("names the file's own line when styles, scripts and comments come first", () => {
    const page = [
      "<!doctype html><html><head>",
      "<style>",
      ".card {",
      "  color: red;",
      "}",
      "</style>",
      "<!-- hero",
      "     section -->",
      "<script>",
      "const a = 1;",
      "</script>",
      "</head><body>",
      "<main>x</main>",
      "</div>",
      "</body></html>"
    ].join("\n");
    expect(findBalanceErrors("index.html", page)).toEqual([
      "Line 14: unexpected closing </div> tag."
    ]);
  });

  it("reports a stray closing tag once and keeps the elements around it open", () => {
    const page =
      "<html><body>\n<section><p>x</p></section>\n</div>\n<footer>y</footer>\n</body></html>";
    expect(findBalanceErrors("index.html", page)).toEqual([
      "Line 3: unexpected closing </div> tag."
    ]);
  });

  it("keeps XML strict: an omitted end tag is an error there", () => {
    expect(findBalanceErrors("feed.xml", "<list><li>one<li>two</list>")).not.toEqual([]);
  });

  it("reads many unclosed openers in linear time and still reports the real error", () => {
    for (const opener of ["<!--", "<script>", "<![CDATA[", "<style>", "<textarea>"]) {
      const page = `${opener} `.repeat(20_000) + "</div>";
      expect(Array.isArray(findBalanceErrors("page.html", page))).toBe(true);
    }
    expect(findBalanceErrors("page.html", "<!-- a\nb -->\n</div>")).toEqual([
      "Line 3: unexpected closing </div> tag."
    ]);
  });
});

describe("findBalanceErrors on hostile markup", () => {
  it("skips a comment that ends with `--!>`", () => {
    expect(findBalanceErrors("index.html", "<div><!-- <span> --!></div>")).toEqual([]);
  });

  it("reads tags with space after `<` and after `/`", () => {
    expect(findBalanceErrors("index.html", "< div>x< / div>")).toEqual([]);
  });

  it("scans a long run of white space after `<` in linear time", () => {
    const start = performance.now();
    findBalanceErrors("index.html", `<${"\t".repeat(200_000)}`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
