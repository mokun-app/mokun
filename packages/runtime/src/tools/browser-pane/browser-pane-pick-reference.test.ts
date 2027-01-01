import { describe, expect, it } from "vitest";
import { formatPickedElementReference, pickedElementLabel } from "./browser-pane-pick-reference.js";
import {
  cssEscapeIdentifier,
  parsePickedElement,
  pickedElementSelector
} from "./browser-pane-picked-element.js";

const raw = {
  tag: "button",
  classes: ["btn", "primary", 7],
  attributes: { type: "submit", "aria-label": 3 },
  text: "Sign in",
  textTruncated: false,
  html: '<button class="btn primary" type="submit">Sign in</button>',
  htmlTruncated: false,
  rect: { x: 120, y: 340, width: 96, height: 32 },
  viewport: { width: 1280, height: 800 },
  shadow: false,
  path: [
    { tag: "button", nthOfType: 2, ofType: 2 },
    { tag: "form", nthOfType: 1, ofType: 1 },
    { tag: "div", id: "login", idUnique: true, nthOfType: 3, ofType: 4 },
    { tag: "body", nthOfType: 1, ofType: 1 }
  ]
};

describe("parsePickedElement", () => {
  it("keeps valid facts and drops malformed ones", () => {
    const element = parsePickedElement(raw, { role: "button", name: "  Sign\n in " });
    expect(element).toMatchObject({
      tag: "button",
      role: "button",
      name: "Sign in",
      classes: ["btn", "primary"],
      attributes: { type: "submit" }
    });
    expect(element?.path).toHaveLength(4);
  });

  it("rejects answers that are not an element and fills a missing path", () => {
    expect(parsePickedElement(null)).toBeNull();
    expect(parsePickedElement({ tag: "" })).toBeNull();
    expect(parsePickedElement({ tag: "p" })?.path).toEqual([{ tag: "p", nthOfType: 1, ofType: 1 }]);
  });
});

describe("pickedElementSelector", () => {
  it("anchors on the nearest unique id", () => {
    expect(pickedElementSelector(parsePickedElement(raw)!.path)).toBe(
      "#login > form > button:nth-of-type(2)"
    );
  });

  it("falls back to an nth-of-type chain from body when ids repeat", () => {
    expect(
      pickedElementSelector([
        { tag: "a", id: "x", idUnique: false, nthOfType: 1, ofType: 1 },
        { tag: "li", nthOfType: 3, ofType: 5 },
        { tag: "body", nthOfType: 1, ofType: 1 },
        { tag: "html", nthOfType: 1, ofType: 1 }
      ])
    ).toBe("body > li:nth-of-type(3) > a");
  });

  it("escapes ids like CSS.escape", () => {
    expect(cssEscapeIdentifier("1st")).toBe("\\31 st");
    expect(cssEscapeIdentifier("a.b:c")).toBe("a\\.b\\:c");
    expect(cssEscapeIdentifier("-")).toBe("\\-");
    expect(cssEscapeIdentifier("über-ok_1")).toBe("über-ok_1");
  });
});

describe("pickedElementLabel", () => {
  it("names the tag plus what the user sees, safe as a file name", () => {
    expect(pickedElementLabel(parsePickedElement(raw, { name: "Sign in" })!)).toBe(
      "button · Sign in"
    );
    expect(pickedElementLabel(parsePickedElement({ tag: "div", id: "main", text: "" })!)).toBe(
      "div#main"
    );
    expect(
      pickedElementLabel(parsePickedElement({ tag: "a", text: "a/b: c ".repeat(20) })!)
    ).toMatch(/^a · a b c a b c.*…$/);
  });
});

describe("formatPickedElementReference", () => {
  it("writes page, element, selector and fenced page content", () => {
    const element = parsePickedElement(
      { ...raw, html: "<code>```js</code>" },
      { role: "button", name: "Sign in" }
    )!;
    const reference = formatPickedElementReference(element, {
      url: "https://example.com/login",
      title: "Login"
    });
    expect(reference.label).toBe("button · Sign in");
    expect(reference.reference).toEqual({
      kind: "browser_element",
      url: "https://example.com/login",
      title: "Login",
      tag: "button",
      selector: "#login > form > button:nth-of-type(2)",
      role: "button",
      name: "Sign in"
    });
    expect(reference.selector).toBe("#login > form > button:nth-of-type(2)");
    expect(reference.markdown).toContain("- Page: Login — https://example.com/login");
    expect(reference.markdown).toContain(
      "- Element: `<button>`, role `button`, accessible name `Sign in`"
    );
    expect(reference.markdown).toContain(
      "- Box: x 120, y 340, 96×32 CSS px in a 1280×800 viewport"
    );
    // A fence longer than the page's own backtick run keeps the HTML inside it.
    expect(reference.markdown).toContain("````html\n<code>```js</code>\n````");
    expect(reference.markdown).toContain("still open in this chat's browser pane");
  });

  it("names an element without a name of its own by the text it shows", () => {
    const bold = parsePickedElement({ tag: "b", text: " Lotte\n Brand " })!;
    const { reference } = formatPickedElementReference(bold, {
      url: "https://example.com/plan",
      title: "Plan"
    });
    expect(reference.name).toBe("Lotte Brand");
  });

  it("names the Design preview and the chat file for a design page", () => {
    const element = parsePickedElement(raw)!;
    const reference = formatPickedElementReference(
      element,
      {
        url: "file:///p/chats/s/artifacts/landing/index.html",
        title: "Landing",
        file: {
          ref: "artifacts/landing/index.html",
          abs: "/p/chats/s/artifacts/landing/index.html"
        }
      },
      "design-preview"
    );
    expect(reference.markdown).toMatch(/^# Element the user picked in the Design preview\n/);
    expect(reference.markdown).not.toContain("browser pane");
    expect(reference.markdown).toContain(
      "- Page: Landing — `artifacts/landing/index.html` (absolute: `/p/chats/s/artifacts/landing/index.html`)"
    );
    expect(reference.reference.url).toBe("file:///p/chats/s/artifacts/landing/index.html");
    expect(reference.reference.selectors).toEqual([reference.selector]);
  });

  it("carries every selected element's selector of a page file, but not a capped selection", () => {
    const first = parsePickedElement(raw)!;
    const second = parsePickedElement({
      ...raw,
      path: [
        { tag: "p", nthOfType: 2, ofType: 3 },
        { tag: "body", nthOfType: 1, ofType: 1 }
      ]
    })!;
    const page = {
      url: "file:///p/chats/s/artifacts/landing/index.html",
      title: "Landing",
      file: { ref: "artifacts/landing/index.html", abs: "/p/chats/s/artifacts/landing/index.html" }
    };
    const whole = formatPickedElementReference(first, page, "design-preview", { others: [second] });
    expect(whole.reference.selectors).toEqual([whole.selector, "body > p:nth-of-type(2)"]);
    const capped = formatPickedElementReference(first, page, "design-preview", {
      others: [second],
      omitted: 3
    });
    expect(capped.reference.selectors).toBeUndefined();
    expect(
      formatPickedElementReference(first, { url: "https://example.com/", title: "" }).reference
        .selectors
    ).toBeUndefined();
  });
});

describe("formatPickedElementReference deck slides", () => {
  const element = parsePickedElement(raw)!;
  const page = { url: "file:///tmp/deck.html", title: "Deck" };

  it("names the enclosing slide before the element facts", () => {
    const { markdown } = formatPickedElementReference(element, page, "design-preview", {
      slides: [{ index: 2, id: "pricing", hash: "abc123def456" }]
    });
    const line =
      "- Deck slide: index 2 (zero-based), id `pricing`, hash `abc123def456` — the hash changes when the slide's markup changes";
    expect(markdown).toContain(line);
    expect(markdown.indexOf(line)).toBeLessThan(markdown.indexOf("- Element:"));
  });

  it("leaves out the id of a slide without one and names several slides", () => {
    const { markdown } = formatPickedElementReference(element, page, "design-preview", {
      slides: [
        { index: 0, id: "", hash: "aaaaaaaaaaaa" },
        { index: 1, id: "b", hash: "bbbbbbbbbbbb" }
      ]
    });
    expect(markdown).toContain(
      "- Deck slides: index 0 (zero-based), hash `aaaaaaaaaaaa`; index 1 (zero-based), id `b`, hash `bbbbbbbbbbbb`"
    );
  });

  it("is unchanged without slides", () => {
    const plain = formatPickedElementReference(element, page, "design-preview").markdown;
    const empty = formatPickedElementReference(element, page, "design-preview", { slides: [] });
    expect(empty.markdown).toBe(plain);
    expect(plain).not.toContain("Deck slide");
  });
});

describe("formatPickedElementReference frames", () => {
  it("names the iframe a pick came from and keeps a main-document pick as it was", () => {
    const page = { url: "https://shop.example/cart", title: "Cart" };
    const inFrame = {
      ...parsePickedElement({ ...raw, frameUrl: "https://pay.example/widget" })!,
      frame: { origin: "https://pay.example", selector: "#outer >> iframe:nth-of-type(2)" }
    };
    const framed = formatPickedElementReference(inFrame, page).markdown;
    expect(framed).toContain(
      "- Inside iframe: https://pay.example/widget (origin `https://pay.example`, iframe selector `#outer >> iframe:nth-of-type(2)`)"
    );
    const plain = formatPickedElementReference(parsePickedElement(raw)!, page).markdown;
    expect(plain).not.toContain("Inside iframe");
  });
});
