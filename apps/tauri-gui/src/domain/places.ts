/**
 * Place card projection — runtime owner
 * `packages/runtime/src/agent/presentation/places.ts`: a `show_places` tool row
 * carries `presentation.places`, drawn as a numbered list with Apple Maps /
 * Google Maps buttons. The runtime normalizes the fields and builds the map
 * URLs (single encoder); this module decodes them.
 */

import { isRecord } from "./is-record.js";

export interface PlaceView {
  name: string;
  address?: string;
  note?: string;
  /** What a geocoder is asked for. */
  searchQuery: string;
  appleMapsUrl: string;
  googleMapsUrl: string;
}

export interface PlacesView {
  title?: string;
  region?: string;
  places: PlaceView[];
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readPlace(value: unknown): PlaceView | undefined {
  if (!isRecord(value)) return undefined;
  const name = text(value.name);
  if (!name) return undefined;
  const place: PlaceView = {
    name,
    searchQuery: text(value.searchQuery) ?? name,
    appleMapsUrl: text(value.appleMapsUrl) ?? "",
    googleMapsUrl: text(value.googleMapsUrl) ?? ""
  };
  const address = text(value.address);
  if (address) place.address = address;
  const note = text(value.note);
  if (note) place.note = note;
  return place;
}

export function readPlaces(value: unknown): PlacesView | undefined {
  if (!isRecord(value) || !Array.isArray(value.places)) return undefined;
  const places = value.places
    .map(readPlace)
    .filter((place): place is PlaceView => place !== undefined);
  if (places.length === 0) return undefined;
  const view: PlacesView = { places };
  const title = text(value.title);
  if (title) view.title = title;
  const region = text(value.region);
  if (region) view.region = region;
  return view;
}

export interface PlaceCoordinate {
  lat: number;
  lng: number;
}

/** What `resolvePlaces` answers (runtime `ipc` method; coordinates are a lookup result, never stored on the message). */
export interface PlacesResolveReply {
  success: boolean;
  coordinates?: unknown;
  reason?: string;
}

function readCoordinate(value: unknown): PlaceCoordinate | null {
  if (!isRecord(value)) return null;
  const { lat, lng } = value;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/**
 * The reply's coordinates aligned to the card's places (same index), or
 * `undefined` when no place resolved. A short or malformed list pads with
 * `null`, so a row never takes another row's pin.
 */
export function readPlaceCoordinates(
  value: unknown,
  count: number
): Array<PlaceCoordinate | null> | undefined {
  if (!Array.isArray(value)) return undefined;
  const aligned = Array.from({ length: count }, (_, index) => readCoordinate(value[index]));
  return aligned.some((entry) => entry !== null) ? aligned : undefined;
}
