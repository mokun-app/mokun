import { describe, expect, it } from "vitest";

import { applyDesignEdit } from "./design-edits.js";

const PAGE = `<!doctype html><html><head><title>Shop</title></head><body><section id="hero"><img class="photo" src="old.jpg" srcset="old.jpg 1x, old@2x.jpg 2x" sizes="50vw" alt="Old"></section><picture><source srcset="wide.webp" media="(min-width: 800px)"><source srcset="small.webp"><img src="fallback.jpg"></picture><p>Text</p></body></html>`;

function ok(result: ReturnType<typeof applyDesignEdit>): string {
  if (!result.ok) throw new Error(result.error);
  return result.html;
}

describe("image edits", () => {
  it("points an image at its new file and drops the source set that would keep the old one", () => {
    const html = ok(
      applyDesignEdit(PAGE, {
        kind: "image",
        selector: "#hero > img",
        src: "images/team-ab12cd34.png"
      })
    );
    expect(html).toContain('<img class="photo" src="images/team-ab12cd34.png" alt="Old">');
    expect(html).not.toContain('srcset="old.jpg');
    expect(html).not.toContain("sizes=");
    expect(html).toContain("<p>Text</p>");
  });

  it("replaces the image of a picked picture and takes the picture's sources away", () => {
    const html = ok(
      applyDesignEdit(PAGE, { kind: "image", selector: "body > picture", src: "images/a.webp" })
    );
    expect(html).toContain('<picture><img src="images/a.webp"></picture>');
  });

  it("refuses a path outside the page's images folder, an element that is no image and a missing one", () => {
    for (const src of ["../x.png", "https://x.test/a.png", "images/../a.png", "images/a b.png"]) {
      expect(applyDesignEdit(PAGE, { kind: "image", selector: "#hero > img", src })).toMatchObject({
        code: "edit_value_refused"
      });
    }
    expect(
      applyDesignEdit(PAGE, { kind: "image", selector: "body > p", src: "images/a.png" })
    ).toMatchObject({ code: "edit_not_an_image" });
    expect(
      applyDesignEdit(PAGE, { kind: "image", selector: "#nope", src: "images/a.png" })
    ).toMatchObject({ code: "edit_target_missing" });
  });

  it("sets the alt text escaped, adds it where there is none and keeps an empty one as decorative", () => {
    const set = ok(
      applyDesignEdit(PAGE, {
        kind: "attribute",
        selector: "#hero > img",
        name: "alt",
        value: 'Team "A" & <B>'
      })
    );
    expect(set).toContain('alt="Team &quot;A&quot; &amp; &lt;B>"');
    expect(set.match(/alt=/g)).toHaveLength(1);
    const added = ok(
      applyDesignEdit(PAGE, {
        kind: "attribute",
        selector: "body > picture > img",
        name: "alt",
        value: ""
      })
    );
    expect(added).toContain('<img src="fallback.jpg" alt="">');
  });

  it("refuses alt on a non-image and any other attribute", () => {
    expect(
      applyDesignEdit(PAGE, { kind: "attribute", selector: "body > p", name: "alt", value: "x" })
    ).toMatchObject({ code: "edit_not_an_image" });
    expect(
      applyDesignEdit(PAGE, {
        kind: "attribute",
        selector: "#hero > img",
        name: "onerror" as "alt",
        value: "x"
      })
    ).toMatchObject({ code: "edit_property_refused" });
  });

  it("writes object-fit as a style edit, refusing a value that could leave the rule", () => {
    const html = ok(
      applyDesignEdit(PAGE, {
        kind: "style",
        selector: "#hero > img",
        props: { "object-fit": "cover" }
      })
    );
    expect(html).toContain("#hero > img { object-fit: cover !important; }");
    expect(
      applyDesignEdit(PAGE, {
        kind: "style",
        selector: "#hero > img",
        props: { "object-fit": "cover; } body {" }
      })
    ).toMatchObject({ code: "edit_value_refused" });
  });
});
