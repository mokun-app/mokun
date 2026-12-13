import { describe, expect, it } from "vitest";
import { blendOver, paletteFor, tintColor } from "../../ui/theme/tokens.js";
import { mapStyleUrl, themeMapStyle, type MapStyleJson } from "./place-map-style.js";

function style(): MapStyleJson {
  return {
    version: 8,
    sprite: "https://tiles.openfreemap.org/sprites/ofm/ofm",
    layers: [
      { id: "background", type: "background", paint: { "background-color": "rgb(1,2,3)" } },
      {
        id: "water",
        type: "fill",
        "source-layer": "water",
        paint: { "fill-color": "rgb(1,2,3)", "fill-antialias": true }
      },
      {
        id: "park",
        type: "fill",
        "source-layer": "park",
        paint: { "fill-color": "rgb(1,2,3)" }
      },
      {
        id: "landuse_residential",
        type: "fill",
        "source-layer": "landuse",
        paint: { "fill-color": "rgb(1,2,3)", "fill-opacity": 0.5 }
      },
      {
        id: "building",
        type: "fill",
        "source-layer": "building",
        paint: { "fill-color": "rgb(1,2,3)", "fill-outline-color": "rgb(1,2,3)" }
      },
      {
        id: "highway_major_casing",
        type: "line",
        "source-layer": "transportation",
        paint: { "line-color": "rgb(1,2,3)", "line-width": 4 }
      },
      {
        id: "highway_major_inner",
        type: "line",
        "source-layer": "transportation",
        filter: ["==", "class", "primary"],
        paint: { "line-color": ["interpolate", ["linear"], ["zoom"], 5, "red", 10, "blue"] }
      },
      {
        id: "waterway",
        type: "line",
        "source-layer": "waterway",
        paint: { "line-color": "rgb(1,2,3)" }
      },
      {
        id: "label_city",
        type: "symbol",
        "source-layer": "place",
        layout: { "text-field": "{name}", "text-font": ["Noto Sans Regular"] },
        paint: { "text-color": "rgb(1,2,3)", "text-halo-color": "rgb(1,2,3)", "text-halo-width": 1 }
      },
      {
        id: "road_shield",
        type: "symbol",
        "source-layer": "transportation_name",
        layout: { "icon-image": "shield" },
        paint: {}
      }
    ]
  };
}

function paint(result: MapStyleJson, id: string): Record<string, unknown> {
  return result.layers.find((layer) => layer.id === id)?.paint ?? {};
}

describe("themeMapStyle", () => {
  it.each(["light", "dark"] as const)("paints roles from the %s palette tokens", (mode) => {
    const palette = paletteFor(mode);
    const result = themeMapStyle(style(), mode);
    expect(paint(result, "background")["background-color"]).toBe(palette.panelBackground);
    expect(paint(result, "water")["fill-color"]).toBe(
      blendOver(tintColor(mode, "blue"), 0.3, palette.panelBackground)
    );
    expect(paint(result, "park")["fill-color"]).toBe(
      blendOver(tintColor(mode, "green"), 0.14, palette.panelBackground)
    );
    expect(paint(result, "label_city")["text-color"]).toBe(palette.inkMuted);
    expect(paint(result, "label_city")["text-halo-color"]).toBe(palette.panelBackground);
    expect(paint(result, "highway_major_inner")["line-color"]).toBe(
      blendOver(palette.ink, 0.2, palette.panelBackground)
    );
    expect(paint(result, "highway_major_casing")["line-color"]).toBe(
      blendOver(palette.ink, 0.09, palette.panelBackground)
    );
  });

  it("keeps geometry, widths, opacity, filters and the sprite", () => {
    const result = themeMapStyle(style(), "light");
    expect(paint(result, "highway_major_casing")["line-width"]).toBe(4);
    expect(paint(result, "landuse_residential")["fill-opacity"]).toBe(0.5);
    expect(paint(result, "label_city")["text-halo-width"]).toBe(1);
    expect(result.layers.find((layer) => layer.id === "highway_major_inner")?.filter).toEqual([
      "==",
      "class",
      "primary"
    ]);
    expect(result.sprite).toBe("https://tiles.openfreemap.org/sprites/ofm/ofm");
  });

  it("leaves icon-only symbol layers alone and does not mutate the input", () => {
    const input = style();
    const result = themeMapStyle(input, "dark");
    expect(result.layers.find((layer) => layer.id === "road_shield")).toBe(input.layers[9]);
    expect(paint(input, "water")["fill-color"]).toBe("rgb(1,2,3)");
  });

  it("drops fill patterns whose sprite image may be missing", () => {
    const input = style();
    input.layers.push({
      id: "landcover_wood",
      type: "fill",
      "source-layer": "landcover",
      paint: { "fill-pattern": "wood-pattern", "fill-opacity": 0.4 }
    });
    const wood = paint(themeMapStyle(input, "dark"), "landcover_wood");
    expect(wood["fill-pattern"]).toBeUndefined();
    expect(wood["fill-opacity"]).toBe(0.4);
    expect(wood["fill-color"]).toBeDefined();
  });

  it("tells light and dark apart with different land tones", () => {
    const light = paint(themeMapStyle(style(), "light"), "background")["background-color"];
    const dark = paint(themeMapStyle(style(), "dark"), "background")["background-color"];
    expect(light).not.toBe(dark);
  });

  it("asks only the OpenFreeMap host for a style", () => {
    expect(mapStyleUrl("light")).toBe("https://tiles.openfreemap.org/styles/positron");
    expect(mapStyleUrl("dark")).toBe("https://tiles.openfreemap.org/styles/dark");
  });
});
