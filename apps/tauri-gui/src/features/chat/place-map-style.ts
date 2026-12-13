/**
 * OpenFreeMap style in Mokun's look. The public styles (positron / dark) are
 * OpenMapTiles layer sets; their colors are replaced by roles derived from the
 * palette tokens, so the map follows the theme and no color lives here. Layers
 * are matched by source-layer and type, not by id, because the two styles name
 * their layers differently.
 */

import { blendOver, paletteFor, tintColor, type ThemeMode } from "../../ui/theme/tokens.js";

/** Public OpenFreeMap styles; style JSON, sprites, glyphs and tiles all live on this host. */
export const OPENFREEMAP_ORIGIN = "https://tiles.openfreemap.org";

export function mapStyleUrl(mode: ThemeMode): string {
  return `${OPENFREEMAP_ORIGIN}/styles/${mode === "dark" ? "dark" : "positron"}`;
}

interface StyleLayer {
  id: string;
  type: string;
  "source-layer"?: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface MapStyleJson {
  layers: StyleLayer[];
  [key: string]: unknown;
}

interface MapRoles {
  land: string;
  landMuted: string;
  green: string;
  water: string;
  building: string;
  buildingEdge: string;
  road: string;
  roadCasing: string;
  boundary: string;
  label: string;
  halo: string;
}

/** Mix strengths of ink / tint over the land tone. @provenance design — soft, so pins and labels carry the map. */
const MIX = {
  landMuted: 0.8,
  green: 0.14,
  water: 0.3,
  building: 0.06,
  buildingEdge: 0.1,
  road: 0.2,
  roadCasing: 0.09,
  boundary: 0.28
} as const;

export function mapRoles(mode: ThemeMode): MapRoles {
  const palette = paletteFor(mode);
  const land = palette.panelBackground;
  return {
    land,
    landMuted: blendOver(palette.panelMuted, MIX.landMuted, land),
    green: blendOver(tintColor(mode, "green"), MIX.green, land),
    water: blendOver(tintColor(mode, "blue"), MIX.water, land),
    building: blendOver(palette.ink, MIX.building, land),
    buildingEdge: blendOver(palette.ink, MIX.buildingEdge, land),
    road: blendOver(palette.ink, MIX.road, land),
    roadCasing: blendOver(palette.ink, MIX.roadCasing, land),
    boundary: blendOver(palette.ink, MIX.boundary, land),
    label: palette.inkMuted,
    halo: land
  };
}

const GREEN_ID = /park|wood|forest|grass|nature|garden|pitch|cemetery/i;

function fillRole(layer: StyleLayer, roles: MapRoles): Record<string, string> {
  switch (layer["source-layer"]) {
    case "water":
      return { "fill-color": roles.water };
    case "building":
      return { "fill-color": roles.building, "fill-outline-color": roles.buildingEdge };
    case "transportation":
      return { "fill-color": roles.road };
    case "park":
      return { "fill-color": roles.green };
    case "landcover":
    case "landuse":
      return { "fill-color": GREEN_ID.test(layer.id) ? roles.green : roles.landMuted };
    default:
      return { "fill-color": roles.landMuted };
  }
}

function lineRole(layer: StyleLayer, roles: MapRoles): Record<string, string> {
  switch (layer["source-layer"]) {
    case "waterway":
      return { "line-color": roles.water };
    case "boundary":
      return { "line-color": roles.boundary };
    case "transportation":
    case "aeroway":
      return { "line-color": /casing/i.test(layer.id) ? roles.roadCasing : roles.road };
    default:
      return { "line-color": roles.boundary };
  }
}

function symbolRole(layer: StyleLayer, roles: MapRoles): Record<string, string> {
  return layer.layout?.["text-field"] === undefined
    ? {}
    : { "text-color": roles.label, "text-halo-color": roles.halo };
}

/** A copy of the OpenFreeMap style with Mokun's colors; geometry, filters, widths and fonts stay. */
export function themeMapStyle(style: MapStyleJson, mode: ThemeMode): MapStyleJson {
  const roles = mapRoles(mode);
  const layers = style.layers.map((layer): StyleLayer => {
    let paint: Record<string, string> = {};
    if (layer.type === "background") paint = { "background-color": roles.land };
    else if (layer.type === "fill") paint = fillRole(layer, roles);
    else if (layer.type === "line") paint = lineRole(layer, roles);
    else if (layer.type === "symbol") paint = symbolRole(layer, roles);
    if (Object.keys(paint).length === 0) return layer;
    // A pattern wins over the color and its sprite image is not always shipped (the dark style's wood).
    const { "fill-pattern": _fill, "line-pattern": _line, ...rest } = layer.paint ?? {};
    return { ...layer, paint: { ...rest, ...paint } };
  });
  return { ...style, layers };
}

const styleCache = new Map<string, Promise<MapStyleJson>>();

/** The themed style for a mode; fetched once per mode, a failed fetch is not cached. */
export function loadThemedMapStyle(mode: ThemeMode): Promise<MapStyleJson> {
  const url = mapStyleUrl(mode);
  let cached = styleCache.get(url);
  if (!cached) {
    cached = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`map style ${response.status}`);
        return response.json() as Promise<MapStyleJson>;
      })
      .then((style) => themeMapStyle(style, mode));
    styleCache.set(url, cached);
    cached.catch(() => styleCache.delete(url));
  }
  return cached;
}

/** Test helper — forget fetched styles so a case can control the fetch. */
export function resetMapStyleCacheForTests(): void {
  styleCache.clear();
}
