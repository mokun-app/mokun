import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { describe, expect, it } from "vitest";

import { scriptColorSites } from "./design-pack-script-colors.mjs";

const ENGINE = path.resolve(
  import.meta.dirname,
  "../packages/runtime/design-pack/skills/design-animation/clip"
);
const source = (file) => readFileSync(path.join(ENGINE, file), "utf8");

/** The engine's palette plane in a sandbox whose page defines `roles` (`{ "--bg": "#fff", … }`). */
function loadPalette(roles = {}) {
  const sandbox = {};
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const probe = {
    parentNode: null,
    style: {
      value: "",
      get color() {
        return this.value;
      },
      set color(v) {
        const m = /^color\(from (#[0-9a-f]{6}) srgb r g b \/ alpha\)$/i.exec(v) ?? [null, null];
        const direct = /^#[0-9a-f]{6}$/i.test(v);
        this.value = m[1] || direct ? v : "";
        this.base = m[1] ?? (direct ? v : null);
      }
    }
  };
  const root = {
    appendChild(el) {
      el.parentNode = root;
    }
  };
  Object.assign(sandbox, {
    window: sandbox,
    document: { documentElement: root, createElement: () => probe, head: null },
    getComputedStyle: (el) =>
      el === root
        ? { getPropertyValue: (name) => roles[name] ?? "" }
        : {
            color: `color(srgb ${hex(probe.style.base ?? "#000000")
              .map((v) => v / 255)
              .join(" ")})`
          }
  });
  vm.createContext(sandbox);
  for (const file of ["lib/util.js", "lib/paint.js", "lib/palette.js"]) {
    vm.runInContext(source(file), sandbox, { filename: file });
  }
  return sandbox.PALETTE;
}

const T1_ROLES = { "--bg": "#000000", "--fg": "#ffffff", "--accent": "#2dcff4" };
const LIGHT = {
  "--bg": "#ffffff",
  "--fg": "#161616",
  "--accent": "#0f62fe",
  "--success": "#24a148",
  "--warn": "#f1c21b",
  "--danger": "#da1e28"
};
const hue = (h) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const base = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (((base * 60) % 360) + 360) % 360;
};
const turn = (a, b) => ((hue(b) - hue(a) + 540) % 360) - 180;

describe("palette plane: designed look", () => {
  it("returns every designed colour unchanged when the page's bg, fg and accent are the film's own", () => {
    const P = loadPalette();
    for (const roles of [{}, { "--bg": "#000000" }, T1_ROLES]) {
      const pal = loadPalette(roles).make("t1_3b1b");
      for (const [slot, spec] of Object.entries(P.THEMES.t1_3b1b.slots)) {
        expect(pal[slot]).toBe(Array.isArray(spec) ? spec[0] : spec);
      }
    }
  });

  it("keeps every grammar's designed look on a page that declares its own anchors", () => {
    const anchors = (theme) => {
      const s = loadPalette().THEMES[theme].slots;
      return { "--bg": s.bg, "--fg": s.fg, "--accent": s.accent };
    };
    for (const theme of Object.keys(loadPalette().THEMES)) {
      const P = loadPalette(anchors(theme));
      const pal = P.make(theme);
      for (const [slot, spec] of Object.entries(P.THEMES[theme].slots)) {
        expect(pal[slot], `${theme}.${slot}`).toBe(Array.isArray(spec) ? spec[0] : spec);
      }
    }
  });

  it("resolves slot names, theme aliases, hex and expressions to '#rrggbb'", () => {
    const pal = loadPalette().make("t1_3b1b");
    expect(pal.c("YELLOW")).toBe(pal.warn);
    expect(pal.c("BLUE_C")).toBe(pal.accent);
    expect(pal.c("#abc")).toBe("#aabbcc");
    expect(pal.c("#FFAA00")).toBe("#ffaa00");
    expect(pal.c("")).toBeNull();
    expect(pal.c("not a colour")).toBeNull();
    expect(pal.a("fg", 0.3)).toBe("rgba(255,255,255,0.3)");
  });
});

describe("palette plane: a design system re-anchors the film", () => {
  it("takes the roles the page defines and keeps the film's own for the rest", () => {
    const pal = loadPalette(LIGHT).make("t1_3b1b");
    expect(pal.bg).toBe("#ffffff");
    expect(pal.fg).toBe("#161616");
    expect(pal.accent).toBe("#0f62fe");
    expect(pal.warn).toBe("#f1c21b");
    expect(pal.c("RED_C")).toBe("#da1e28");
    expect(pal.dark).toBe(false);
  });

  it("places a decoration slot between the page's bg and fg the way the film placed it", () => {
    const pal = loadPalette(LIGHT).make("t1_3b1b");
    const light = (h) => parseInt(h.slice(1, 3), 16);
    // greyA sat near the film's fg (white on black); on a light page it sits near the dark fg
    expect(light(pal.greyA)).toBeLessThan(light(pal.greyC));
    expect(light(pal.greyC)).toBeLessThan(light(pal.greyE));
    for (const slot of ["greyA", "greyB", "greyC", "greyD", "greyE"]) {
      expect(light(pal[slot])).toBeGreaterThanOrEqual(light(pal.fg));
      expect(light(pal[slot])).toBeLessThanOrEqual(light(pal.bg));
    }
  });

  it("turns a hue slot with the accent and keeps it distinct from the roles it sits beside", () => {
    const designed = loadPalette().make("t1_3b1b");
    const pal = loadPalette(LIGHT).make("t1_3b1b");
    const shift = turn(designed.accent, pal.accent);
    expect(Math.abs(shift)).toBeGreaterThan(20);
    expect(Math.abs(turn(designed.teal, pal.teal) - shift)).toBeLessThan(25);
    expect(pal.teal).not.toBe(pal.accent);
  });

  it("flags a dark page and lets a film composited over a picture keep its own ink", () => {
    const dark = { "--bg": "#0b1020", "--fg": "#e8ecf8", "--accent": "#6ea8fe" };
    expect(loadPalette(dark).make("t2_keynote_ui").dark).toBe(true);
    const alpha = loadPalette(dark).make("t2_keynote_ui", { alpha: true });
    expect(alpha.bg).toBe("#050508");
    expect(alpha.fg).toBe("#f5f5f7");
  });

  it("lets a variant follow its role only when the page's role is not the film's own", () => {
    const own = loadPalette({ "--bg": "#050508", "--fg": "#f5f5f7", "--accent": "#3d6bff" }).make(
      "t2_keynote_ui"
    );
    expect(own.title).toBe("#f5f3ff");
    expect(own.hi).toBe("#ffffff");
    const system = loadPalette({
      "--bg": "#ffffff",
      "--fg": "#161616",
      "--accent": "#0f62fe"
    }).make("t2_keynote_ui");
    expect(system.title).toBe("#161616");
    expect(system.hi).toBe("#161616");
  });

  it("never returns a colour outside sRGB or a malformed hex", () => {
    const vivid = { "--bg": "#ffffff", "--fg": "#000000", "--accent": "#ff00ff" };
    for (const theme of Object.keys(loadPalette().THEMES)) {
      const pal = loadPalette(vivid).make(theme);
      for (const slot of Object.keys(loadPalette().THEMES[theme].slots)) {
        expect(pal[slot], `${theme}.${slot}`).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });
});

describe("palette plane: explicit colours", () => {
  it("replaces one slot and moves nothing else", () => {
    const pal = loadPalette(LIGHT).make("y3_whiteboard");
    const before = { ...pal };
    pal.set("accent", "#ff5500");
    expect(pal.accent).toBe("#ff5500");
    for (const slot of ["bg", "fg", "penCap", "penBody"]) expect(pal[slot]).toBe(before[slot]);
  });

  it("ignores an empty value and an unknown slot, and survives a refresh", () => {
    const pal = loadPalette().make("y3_whiteboard");
    pal.set("accent", undefined);
    pal.set("nope", "#ff0000");
    expect(pal.accent).toBe("#ef7226");
    pal.set("accent", "#123456");
    expect(pal.refresh()).toBe(false);
    expect(pal.accent).toBe("#123456");
  });

  it("reports a change when the page's roles change", () => {
    const roles = { ...T1_ROLES };
    const pal = loadPalette(roles).make("t1_3b1b");
    expect(pal.refresh()).toBe(false);
    roles["--accent"] = "#ff3366";
    expect(pal.refresh()).toBe(true);
    expect(pal.accent).toBe("#ff3366");
  });
});

describe("palette plane: readability helpers", () => {
  it("keeps a colour that reads and swaps one that does not for the page's fg or bg", () => {
    const pal = loadPalette(LIGHT).make("y5_kinetic_type");
    expect(pal.legible("#161616", "#ffffff", 3)).toBe("#161616");
    expect(pal.legible("#fefefe", "#ffffff", 3)).toBe(pal.fg);
    expect(pal.contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(pal.same("#FFF", "#ffffff")).toBe(true);
    expect(pal.same("accent", "bg")).toBe(false);
  });
});

describe("engine: colours come from the palette plane", () => {
  const files = [
    "clip.js",
    ...readdirSync(path.join(ENGINE, "lib")).map((f) => `lib/${f}`),
    ...readdirSync(path.join(ENGINE, "grammars")).map((f) => `grammars/${f}`)
  ];

  it("holds no colour literal outside lib/palette.js", () => {
    for (const file of files.filter((f) => f !== "lib/palette.js")) {
      expect(
        scriptColorSites(source(file)).map((site) => site.text),
        file
      ).toEqual([]);
    }
  });

  it("has a designed theme for every grammar", () => {
    const P = loadPalette();
    for (const file of readdirSync(path.join(ENGINE, "grammars"))) {
      expect(P.THEMES[file.replace(/\.js$/, "")], file).toBeDefined();
    }
  });
});
