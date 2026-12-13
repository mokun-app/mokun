import { describe, expect, it } from "vitest";

import type { RawPageCapture, RawStyleSample } from "./design-website-page-script.js";
import { parseColor, summarizeCapture } from "./design-website-tokens.js";

const sample = (over: Partial<RawStyleSample>): RawStyleSample => ({
  tag: "a",
  color: null,
  backgroundColor: null,
  borderColor: null,
  borderRadius: "0px",
  fontFamily: "Inter, sans-serif",
  fontSize: "16px",
  fontWeight: "400",
  lineHeight: "24px",
  letterSpacing: "normal",
  paddingBlock: "0px",
  paddingInline: "0px",
  boxShadow: "none",
  textTransform: "none",
  textDecoration: "none",
  ...over
});

const raw: RawPageCapture = {
  title: "Harbor Books",
  lang: "en",
  description: "",
  themeColor: null,
  ogImage: null,
  ogSiteName: null,
  documentHeight: 1200,
  pageBackground: { value: "#ffffff", source: "default" },
  roles: {
    button: [
      sample({ backgroundColor: "#0e7490", color: "#ffffff", borderRadius: "6px" }),
      sample({ backgroundColor: "#0e7490", color: "#ffffff", borderRadius: "6px" }),
      sample({ backgroundColor: "#111111", color: "#ffffff", borderRadius: "2px" })
    ],
    link: [sample({ color: "#0e7490", textDecoration: "underline" })],
    page: [sample({ tag: "body", color: "#222222" })]
  },
  backgrounds: { "#ffffff": 800, "#f3f4f6": 150, "#0e7490": 50 },
  texts: { "#222222": 900, "#0e7490": 100 },
  borders: { "#e5e7eb": 12 },
  radii: { "6px": 9, "2px": 3 },
  spacing: { "8": 10, "16": 20, "24": 8, "12": 2 },
  shadows: {},
  families: { Inter: 900, Georgia: 100 },
  sizes: { "16px|400": 800, "32px|700": 200 },
  fontFaces: [{ family: "Inter", weight: "400", style: "normal" }],
  customProperties: { light: { "--brand": "#0e7490" }, dark: {} },
  stylesheets: ["https://harbor.example/a.css"],
  inlineStyleBytes: 0,
  icons: [],
  logos: []
};

describe("summarizeCapture", () => {
  const tokens = summarizeCapture(raw, {
    url: "https://harbor.example/",
    finalUrl: "https://harbor.example/",
    capturedAt: "2026-01-01T00:00:00.000Z"
  });

  it("takes the most frequent value per role and skips defaults", () => {
    expect(tokens.roles.button).toMatchObject({
      samples: 3,
      backgroundColor: "#0e7490",
      borderRadius: "6px",
      boxShadow: null,
      letterSpacing: null
    });
    expect(tokens.roles.link).toMatchObject({ color: "#0e7490", textDecoration: "underline" });
    expect(tokens.page).toEqual({
      background: "#ffffff",
      backgroundSource: "default",
      text: "#222222"
    });
  });

  it("weights palette and type by share, and finds saturated mid-tones as accents", () => {
    expect(tokens.palette.backgrounds[0]).toEqual({ value: "#ffffff", weight: 0.8 });
    expect(tokens.palette.accents.map((entry) => entry.value)).toEqual(["#0e7490"]);
    expect(tokens.typography.families[0]).toEqual({ value: "Inter", weight: 0.9 });
    expect(tokens.typography.sizes[1]).toEqual({ size: "32px", weight: "700", share: 0.2 });
  });

  it("sorts spacing ascending and guesses the largest base unit most values share", () => {
    expect(tokens.spacing.values.map((entry) => entry.px)).toEqual([8, 12, 16, 24]);
    expect(tokens.spacing.baseUnitGuess).toBe(8);
  });
});

describe("parseColor", () => {
  it("reads hex and rgba, nothing else", () => {
    expect(parseColor("#0e7490")).toEqual([14, 116, 144]);
    expect(parseColor("rgba(10, 20, 30, 0.5)")).toEqual([10, 20, 30]);
    expect(parseColor("var(--x)")).toBeNull();
  });
});
