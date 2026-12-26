import { describe, expect, it } from "vitest";

import { applyDesignEdit, readDesignTweaks, readEditRules } from "./design-edits.js";
import { setRootAttribute } from "./design-html-attribute.js";
import { readRootAttributes } from "../utils/html-root-attributes.js";
import { parseDesignTweaks } from "./design-tweaks.js";

const DECLARATION = {
  tweaks: [
    {
      id: "density",
      label: "Dichte",
      kind: "range",
      var: "--density",
      min: 0.8,
      max: 1.4,
      step: 0.05
    },
    { id: "accent", label: "Akzent", kind: "color", var: "--accent" },
    {
      id: "hero",
      label: "Hero",
      kind: "select",
      attribute: "data-hero",
      options: [
        { label: "Geteilt", value: "split" },
        { label: "Zentriert", value: "centered" }
      ],
      default: "split"
    },
    {
      id: "motion",
      label: "Bewegung",
      kind: "toggle",
      attribute: "data-motion",
      on: "on",
      off: "off"
    },
    { id: "radius", label: "Ecken", kind: "toggle", var: "--radius", on: "16px", off: "2px" }
  ]
};

function page(declaration: unknown = DECLARATION, htmlTag = '<html lang="de" data-motion="on">') {
  return `<!doctype html>${htmlTag}<head><title>Atelier</title>
<style>:root { --density: 1; --accent: #d9480f; --radius: 2px; }</style>
<script type="application/json" id="mokun-tweaks">${JSON.stringify(declaration)}</script>
</head><body><h1>Hallo</h1></body></html>`;
}

function ok(result: ReturnType<typeof applyDesignEdit>): string {
  if (!result.ok) throw new Error(result.error);
  return result.html;
}

describe("declared tweaks", () => {
  it("reads every kind with the value the page has now", () => {
    const tweaks = readDesignTweaks(page());
    expect(tweaks.map((tweak) => [tweak.id, tweak.value])).toEqual([
      ["density", 1],
      ["accent", "#d9480f"],
      ["hero", "split"],
      ["motion", true],
      ["radius", false]
    ]);
    expect(tweaks[0]).toMatchObject({
      kind: "range",
      var: "--density",
      min: 0.8,
      max: 1.4,
      step: 0.05
    });
    expect(tweaks[2]).toMatchObject({ kind: "select", attribute: "data-hero" });
  });

  it("drops entries that fail validation and keeps the rest", () => {
    const bad = [
      { id: "Bad Id", label: "x", kind: "color", var: "--a" },
      { id: "both", label: "x", kind: "color", var: "--a", attribute: "data-a" },
      { id: "nolabel", label: "  ", kind: "color", var: "--a" },
      { id: "colorattr", label: "x", kind: "color", attribute: "data-color" },
      { id: "rangeattr", label: "x", kind: "range", attribute: "data-r", min: 0, max: 1 },
      { id: "brokenvar", label: "x", kind: "color", var: "accent" },
      { id: "mokun", label: "x", kind: "toggle", attribute: "data-mokun-edit", on: "1" },
      {
        id: "selone",
        label: "x",
        kind: "select",
        attribute: "data-a",
        options: [{ label: "a", value: "a" }]
      },
      {
        id: "injection",
        label: "x",
        kind: "select",
        var: "--font",
        options: [
          { label: "a", value: "red; } body { display:none" },
          { label: "b", value: "serif" }
        ]
      },
      {
        id: "badattr",
        label: "x",
        kind: "select",
        attribute: "data-a",
        options: [
          { label: "a", value: 'x" onload="y' },
          { label: "b", value: "b" }
        ]
      },
      { id: "reversed", label: "x", kind: "range", var: "--r", min: 2, max: 1 },
      { id: "vartoggle", label: "x", kind: "toggle", var: "--t", on: "1" },
      { id: "good", label: "Gut", kind: "color", var: "--good" },
      { id: "dupe", label: "Dupe", kind: "color", var: "--good" }
    ];
    expect(parseDesignTweaks(page({ tweaks: bad })).map((tweak) => tweak.id)).toEqual(["good"]);
    expect(parseDesignTweaks(page("not an object"))).toEqual([]);
    expect(parseDesignTweaks("<html><script id='mokun-tweaks'>{oops</script>")).toEqual([]);
  });

  it("caps the count, cuts long labels at a grapheme and defaults the step", () => {
    const many = Array.from({ length: 20 }, (_, index) => ({
      id: `t${index}`,
      label: index === 0 ? "ä".repeat(80) : `Label ${index}`,
      kind: "range",
      var: `--v${index}`,
      min: 0,
      max: 10
    }));
    const tweaks = parseDesignTweaks(page({ tweaks: many }));
    expect(tweaks).toHaveLength(12);
    expect(tweaks[0]!.label.length).toBeLessThanOrEqual(40);
    expect(tweaks[1]).toMatchObject({ step: 0.5, unit: "" });
  });

  it("is blind to a block that is not a script of the page", () => {
    const html = `<html><body><p>&lt;script id="mokun-tweaks"&gt;</p><pre id="mokun-tweaks">${JSON.stringify(DECLARATION)}</pre></body></html>`;
    expect(parseDesignTweaks(html)).toEqual([]);
  });
});

describe("saving a tweak", () => {
  it("writes a range into the edits block as a plain :root declaration, with its unit", () => {
    const withUnit = page({
      tweaks: [
        { id: "gap", label: "Abstand", kind: "range", var: "--gap", min: 4, max: 32, unit: "px" }
      ]
    });
    const next = ok(applyDesignEdit(withUnit, { kind: "tweak", id: "gap", value: 12.50001 }));
    expect(readEditRules(next).get(":root")).toEqual(new Map([["--gap", "12.5px"]]));
    expect(readDesignTweaks(next)[0]).toMatchObject({ id: "gap", value: 12.5 });
  });

  it("writes a color and a var toggle through the token path", () => {
    let next = ok(applyDesignEdit(page(), { kind: "tweak", id: "accent", value: " #112233 " }));
    next = ok(applyDesignEdit(next, { kind: "tweak", id: "radius", value: true }));
    expect(readEditRules(next).get(":root")).toEqual(
      new Map([
        ["--accent", "#112233"],
        ["--radius", "16px"]
      ])
    );
    const read = readDesignTweaks(next);
    expect(read.find((tweak) => tweak.id === "accent")!.value).toBe("#112233");
    expect(read.find((tweak) => tweak.id === "radius")!.value).toBe(true);
  });

  it("sets and replaces a data attribute on the existing <html> tag, and removes it for a toggle without off", () => {
    const next = ok(applyDesignEdit(page(), { kind: "tweak", id: "hero", value: "centered" }));
    expect(next).toContain('<html lang="de" data-motion="on" data-hero="centered">');
    const again = ok(applyDesignEdit(next, { kind: "tweak", id: "hero", value: "split" }));
    expect(again).toContain('<html lang="de" data-motion="on" data-hero="split">');
    const off = ok(applyDesignEdit(again, { kind: "tweak", id: "motion", value: false }));
    expect(off).toContain(
      '<html lang="de" data-hero="split" data-motion="off">'
        .replace(' data-motion="off"', "")
        .replace('data-hero="split"', 'data-motion="off" data-hero="split"')
    );
    expect(readDesignTweaks(off).find((tweak) => tweak.id === "motion")!.value).toBe(false);

    const removable = page({
      tweaks: [{ id: "grain", label: "Korn", kind: "toggle", attribute: "data-grain", on: "1" }]
    });
    const on = ok(applyDesignEdit(removable, { kind: "tweak", id: "grain", value: true }));
    expect(on).toContain('data-grain="1"');
    const gone = ok(applyDesignEdit(on, { kind: "tweak", id: "grain", value: false }));
    expect(gone).toBe(removable);
  });

  it("refuses an unknown tweak and a value outside its kind", () => {
    expect(applyDesignEdit(page(), { kind: "tweak", id: "nope", value: 1 })).toMatchObject({
      code: "edit_tweak_unknown",
      args: { id: "nope" }
    });
    for (const [id, value] of [
      ["density", 2],
      ["density", "1"],
      ["hero", "wide"],
      ["motion", "on"],
      ["accent", "red; } body {"],
      ["accent", "url(x)"]
    ] as const) {
      expect(applyDesignEdit(page(), { kind: "tweak", id, value }), `${id}=${value}`).toMatchObject(
        { ok: false, code: "edit_tweak_value", args: { id } }
      );
    }
  });
});

describe("<html> attribute writes", () => {
  it("handles unquoted and single-quoted values, self-looking attribute text and a missing tag", () => {
    expect(setRootAttribute("<html data-a=x lang=en><body></body>", "data-a", "y")).toBe(
      '<html data-a="y" lang=en><body></body>'
    );
    expect(setRootAttribute('<html title="data-a=1"><body></body>', "data-a", "z")).toBe(
      '<html title="data-a=1" data-a="z"><body></body>'
    );
    expect(setRootAttribute("<!doctype html><body><p>x</p></body>", "data-a", "z")).toBe(
      '<!doctype html><html data-a="z"><body><p>x</p></body>'
    );
    expect(setRootAttribute("<p>x</p>", "data-a", null)).toBe("<p>x</p>");
    expect(setRootAttribute("<html></html>", "onload", "x")).toBe("<html></html>");
    expect(readRootAttributes('<!doctype html><HTML LANG="de" data-a=b>')).toEqual(
      new Map([
        ["lang", "de"],
        ["data-a", "b"]
      ])
    );
  });
});
