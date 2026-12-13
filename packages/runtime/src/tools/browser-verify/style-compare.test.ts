import { describe, expect, it } from "vitest";

import type { RawPageCapture, RawStyleSample } from "../../design/design-website-page-script.js";
import { summarizeCapture, type WebsiteTokens } from "../../design/design-website-tokens.js";
import { compareStyleTokens } from "./style-compare.js";

const sample = (over: Partial<RawStyleSample>): RawStyleSample => ({
  tag: "button",
  color: "#ffffff",
  backgroundColor: "#0e7490",
  borderColor: null,
  borderRadius: "6px",
  fontFamily: '"Inter", sans-serif',
  fontSize: "14px",
  fontWeight: "600",
  lineHeight: "20px",
  letterSpacing: "normal",
  paddingBlock: "8px",
  paddingInline: "16px",
  boxShadow: "none",
  textTransform: "none",
  textDecoration: "none",
  ...over
});

const capture = (over: Partial<RawPageCapture> = {}): RawPageCapture => ({
  title: "Orchard Ledger",
  lang: "en",
  description: "",
  themeColor: null,
  ogImage: null,
  ogSiteName: null,
  documentHeight: 900,
  pageBackground: { value: "#ffffff", source: "body" },
  roles: {
    button: [sample({})],
    page: [sample({ tag: "body", color: "#222222", backgroundColor: null })]
  },
  backgrounds: { "#ffffff": 800, "#0e7490": 40 },
  texts: { "#222222": 500 },
  borders: {},
  radii: { "6px": 4 },
  spacing: { "16": 10, "8": 6 },
  shadows: {},
  families: { Inter: 500 },
  sizes: { "14px|600": 120, "16px|400": 380 },
  fontFaces: [],
  customProperties: { light: {}, dark: {} },
  stylesheets: [],
  inlineStyleBytes: 0,
  icons: [],
  logos: [],
  ...over
});

const tokens = (raw: RawPageCapture): WebsiteTokens =>
  summarizeCapture(raw, { url: "", finalUrl: "", capturedAt: "" });

describe("compareStyleTokens", () => {
  it("reports nothing for two pages that use the same values", () => {
    const result = compareStyleTokens(tokens(capture()), tokens(capture()));
    expect(result).toEqual({ identical: true, differences: {} });
  });

  it("groups what differs by kind, with the role or page area it was measured at", () => {
    const product = capture({
      roles: {
        button: [
          sample({
            backgroundColor: "#2563eb",
            borderRadius: "12px",
            fontFamily: "system-ui, sans-serif",
            fontSize: "16px",
            fontWeight: "500",
            paddingInline: "24px"
          })
        ],
        page: [sample({ tag: "body", color: "#222222", backgroundColor: null })]
      },
      backgrounds: { "#ffffff": 800, "#2563eb": 40 },
      radii: { "12px": 4 },
      spacing: { "24": 10, "8": 6 },
      families: { "system-ui": 500 },
      sizes: { "16px|500": 500 }
    });
    const { differences, identical } = compareStyleTokens(tokens(capture()), tokens(product));

    expect(identical).toBe(false);
    expect(differences.color).toContainEqual({
      at: "button background-color",
      target: "#0e7490",
      compare_to: "#2563eb"
    });
    expect(differences.color).toContainEqual({
      at: "page backgrounds",
      target: "#0e7490",
      compare_to: "#2563eb"
    });
    expect(differences.font_family).toContainEqual({
      at: "button font-family",
      target: "Inter",
      compare_to: "system-ui"
    });
    expect(differences.font_size).toContainEqual({
      at: "button font-size",
      target: "14px",
      compare_to: "16px"
    });
    expect(differences.font_weight).toContainEqual({
      at: "button font-weight",
      target: "600",
      compare_to: "500"
    });
    expect(differences.spacing).toContainEqual({
      at: "button padding-inline",
      target: "16px",
      compare_to: "24px"
    });
    expect(differences.spacing).toContainEqual({
      at: "page spacing values",
      target: "16px",
      compare_to: "24px"
    });
    expect(differences.radius).toContainEqual({
      at: "button border-radius",
      target: "6px",
      compare_to: "12px"
    });
  });

  it("states a value one side lacks entirely as none, and skips a role only one page has", () => {
    const product = capture({
      roles: {
        button: [sample({ borderRadius: "0px" })],
        card: [sample({ tag: "div" })],
        page: [sample({ tag: "body", color: "#222222", backgroundColor: null })]
      }
    });
    const { differences } = compareStyleTokens(tokens(capture()), tokens(product));
    expect(differences.radius).toEqual([
      { at: "button border-radius", target: "6px", compare_to: "none" }
    ]);
    expect(JSON.stringify(differences)).not.toContain("card");
  });

  it("caps each kind and counts what it left out", () => {
    const many = Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [`${index + 2}`, 10 - (index % 3)])
    );
    const product = capture({
      roles: {
        h1: Array.from({ length: 1 }, () => sample({ tag: "h1" })),
        h2: [sample({ tag: "h2", fontSize: "18px" })],
        h3: [sample({ tag: "h3", fontSize: "19px" })],
        h4: [sample({ tag: "h4", fontSize: "20px" })],
        h5: [sample({ tag: "h5", fontSize: "21px" })],
        h6: [sample({ tag: "h6", fontSize: "22px" })],
        link: [sample({ tag: "a", fontSize: "23px" })],
        paragraph: [sample({ tag: "p", fontSize: "24px" })]
      },
      spacing: many
    });
    const target = capture({
      roles: Object.fromEntries(Object.keys(product.roles).map((role) => [role, [sample({})]]))
    });
    const result = compareStyleTokens(tokens(target), tokens(product));
    expect(result.differences.font_size?.length).toBe(6);
    expect(result.omitted?.font_size).toBeGreaterThan(0);
  });
});
