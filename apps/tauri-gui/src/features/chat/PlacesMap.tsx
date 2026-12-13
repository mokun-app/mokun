/**
 * Live vector map of a place card (MapLibre + OpenFreeMap tiles in Mokun's
 * colors, `place-map-style.ts`). Not interactive, so chat scroll is never
 * captured; the numbered pins are the only controls and match the list badges.
 * A map that cannot start (no WebGL, style unreachable) reports `onFailed` and
 * the card keeps its list.
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import type { Map as MapLibreMap, Marker, StyleSpecification } from "maplibre-gl";
import type { PlaceCoordinate } from "../../domain/places.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  motion,
  paletteFor,
  radii,
  typeScale,
  withAlpha,
  type ThemeMode,
  layers,
  sizeStyle,
  weights
} from "../../ui/theme/tokens.js";
import { loadMapLibre, type MapLibre } from "./place-map-loader.js";
import { loadThemedMapStyle, type MapStyleJson } from "./place-map-style.js";

export interface MapPin extends PlaceCoordinate {
  /** Index into the card's places (the badge shows `index + 1`). */
  index: number;
  name: string;
}

/** Map height. @provenance design — about two list rows tall, enough for a neighbourhood. */
export const PLACES_MAP_HEIGHT = 200;

/** Space kept clear around the outermost pins. @provenance design — a badge and a half. */
const FIT_PADDING = 40;
/** Zoom for a single pin and the ceiling when fitting several. @provenance design — street level. */
const PIN_ZOOM = 15;
/** Pin diameter, like the list badge (`PlaceRow`). @provenance design — matches the 24 px list badge. */
const BADGE = 24;
/** Diameter of the selected pin. @provenance design — a third larger than the rest. */
const BADGE_SELECTED = 32;

const CREDITS = [
  { name: "OpenFreeMap", url: "https://openfreemap.org" },
  { name: "OpenMapTiles", url: "https://openmaptiles.org" },
  { name: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" }
] as const;

interface PlacesMapProps {
  mode: ThemeMode;
  pins: readonly MapPin[];
  selected: number | null;
  onSelect: (index: number) => void;
  onFailed: () => void;
  onOpenUrl?: ((url: string) => void) | undefined;
}

interface Live {
  map: MapLibreMap;
  markers: Map<number, Marker>;
}

function styleBadge(element: HTMLElement, mode: ThemeMode, selected: boolean): void {
  const palette = paletteFor(mode);
  const size = selected ? BADGE_SELECTED : BADGE;
  element.dataset.selected = String(selected);
  Object.assign(element.style, {
    width: `${size}px`,
    height: `${size}px`,
    padding: "0",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "50%",
    border: `2px solid ${palette.panelBackground}`,
    background: palette.accentFill,
    color: palette.onAccent,
    fontSize: `${typeScale.badge}px`,
    fontWeight: String(weights.bold),
    cursor: "default",
    boxShadow: `0 1px 4px ${withAlpha(palette.ink, 0.35)}`,
    transition: `width ${motion.quick}, height ${motion.quick}`,
    zIndex: String(selected ? layers.content : layers.base)
  });
}

function pinElement(pin: MapPin, mode: ThemeMode, onSelect: (index: number) => void): HTMLElement {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = String(pin.index + 1);
  element.setAttribute("aria-label", pin.name);
  styleBadge(element, mode, false);
  element.addEventListener("click", () => onSelect(pin.index));
  return element;
}

function fitPins(map: MapLibreMap, lib: MapLibre, pins: readonly MapPin[]): void {
  const first = pins[0];
  if (!first) return;
  if (pins.length === 1) {
    map.jumpTo({ center: [first.lng, first.lat], zoom: PIN_ZOOM });
    return;
  }
  const bounds = new lib.LngLatBounds([first.lng, first.lat], [first.lng, first.lat]);
  for (const pin of pins) bounds.extend([pin.lng, pin.lat]);
  map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: PIN_ZOOM, duration: 0 });
}

const asStyle = (style: MapStyleJson): StyleSpecification => style as unknown as StyleSpecification;

/** Loads MapLibre and the themed style, then builds the map with its pins fitted. */
async function startMap(
  host: HTMLElement,
  pins: readonly MapPin[],
  mode: ThemeMode,
  onSelect: (index: number) => void,
  stillWanted: () => boolean
): Promise<Live | null> {
  const [lib, style] = await Promise.all([loadMapLibre(), loadThemedMapStyle(mode)]);
  if (!stillWanted()) return null;
  const map = new lib.Map({
    container: host,
    style: asStyle(style),
    interactive: false,
    attributionControl: false,
    renderWorldCopies: false
  });
  const markers = new Map<number, Marker>();
  for (const pin of pins) {
    const element = pinElement(pin, mode, onSelect);
    markers.set(pin.index, new lib.Marker({ element }).setLngLat([pin.lng, pin.lat]).addTo(map));
  }
  fitPins(map, lib, pins);
  return { map, markers };
}

function MapCredits({
  mode,
  onOpenUrl
}: {
  mode: ThemeMode;
  onOpenUrl: ((url: string) => void) | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        position: "absolute",
        right: 4,
        bottom: 4,
        display: "flex",
        gap: 4,
        padding: "1px 6px",
        borderRadius: radii.segment,
        ...sizeStyle("sectionLabel"),
        color: palette.inkSecondary,
        background: withAlpha(palette.panelBackground, 0.85)
      }}
    >
      {CREDITS.map((entry) => (
        <button
          key={entry.name}
          type="button"
          disabled={!onOpenUrl}
          style={{
            padding: 0,
            border: "none",
            background: "none",
            font: "inherit",
            color: "inherit",
            cursor: "default"
          }}
          onClick={() => onOpenUrl?.(entry.url)}
        >
          {`© ${entry.name}`}
        </button>
      ))}
    </div>
  );
}

export function PlacesMap({
  mode,
  pins,
  selected,
  onSelect,
  onFailed,
  onOpenUrl
}: PlacesMapProps): JSX.Element {
  const palette = paletteFor(mode);
  const container = useRef<HTMLDivElement>(null);
  const live = useRef<Live | null>(null);
  const modeRef = useRef(mode);
  const callbacks = useRef({ onSelect, onFailed });
  callbacks.current = { onSelect, onFailed };
  const [started, setStarted] = useState(false);

  // One map per card; a theme change swaps the style in place.
  useEffect(() => {
    const host = container.current;
    if (!host) return;
    let disposed = false;
    let created: Live | null = null;
    startMap(
      host,
      pins,
      modeRef.current,
      (index) => callbacks.current.onSelect(index),
      () => !disposed
    )
      .then((map) => {
        if (!map) return;
        created = map;
        live.current = map;
        setStarted(true);
      })
      .catch((error: unknown) => {
        console.warn("[places-map] start failed", error);
        if (!disposed) callbacks.current.onFailed();
      });
    return () => {
      disposed = true;
      created?.map.remove();
      live.current = null;
      setStarted(false);
    };
  }, [pins]);

  useEffect(() => {
    // `started` re-runs this once the map exists, so a theme change that
    // arrived while it was still loading is applied then, not lost.
    const current = live.current;
    if (!current || modeRef.current === mode) return;
    modeRef.current = mode;
    let stale = false;
    loadThemedMapStyle(mode)
      .then((style) => {
        if (stale || live.current !== current) return;
        current.map.setStyle(asStyle(style));
        for (const marker of current.markers.values()) {
          const badge = marker.getElement();
          styleBadge(badge, mode, badge.dataset.selected === "true");
        }
      })
      .catch((error: unknown) => console.warn("[places-map] restyle failed", error));
    return () => {
      stale = true;
    };
  }, [mode, started]);

  useEffect(() => {
    const current = live.current;
    if (!current) return;
    for (const [index, marker] of current.markers) {
      styleBadge(marker.getElement(), modeRef.current, index === selected);
    }
    const pin = pins.find((candidate) => candidate.index === selected);
    if (pin) current.map.flyTo({ center: [pin.lng, pin.lat], essential: false });
  }, [selected, pins, started]);

  return (
    <div
      style={{
        position: "relative",
        height: PLACES_MAP_HEIGHT,
        background: palette.panelBackground,
        overflow: "hidden"
      }}
    >
      <div
        aria-hidden="true"
        className="cx-skeleton"
        style={{ position: "absolute", inset: 0, background: palette.panelMuted }}
      />
      <div
        ref={container}
        role="img"
        aria-label={uiText("chat.places.mapLabel")}
        style={{ position: "absolute", inset: 0 }}
      />
      <MapCredits mode={mode} onOpenUrl={onOpenUrl} />
    </div>
  );
}
