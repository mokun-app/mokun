/**
 * Place card (`show_places`). The model names the places it recommends; the
 * runtime owns the one normalizer and the one set of map strings (geocoder
 * query, Apple Maps and Google Maps URLs), so clients only draw the card and
 * open the URL they are handed. There are no coordinates in the schema —
 * models invent them; a platform geocoder resolves `searchQuery` itself, the
 * runtime's lookup (`place-geocoder.ts`) asks `buildGeocodeQueries`.
 */

import { foldForMatch } from "../../utils/text-segmentation.js";
import { encodeUriValue } from "../../utils/uri-encode.js";
import { looseList, oneLine } from "./loose-list.js";

export interface PlaceFields {
  name: string;
  address?: string;
  note?: string;
}

export interface PlacePresentation extends PlaceFields {
  /** What a client hands to its geocoder: name, address and the part of the region the address lacks. */
  searchQuery: string;
  appleMapsUrl: string;
  googleMapsUrl: string;
}

export interface PlacesFields {
  title?: string;
  region?: string;
  places: PlaceFields[];
}

export interface PlacesPresentation extends Omit<PlacesFields, "places"> {
  places: PlacePresentation[];
}

/** @provenance contract */
export const PLACES_MAX = 10;
/** @provenance cap */
const TITLE_MAX = 80;
/** @provenance cap */
const REGION_MAX = 120;
/** @provenance cap */
const NAME_MAX = 120;
/** @provenance cap */
const ADDRESS_MAX = 200;
/** @provenance cap */
const NOTE_MAX = 240;

function placeFromItem(item: unknown): PlaceFields | undefined {
  const record: Record<string, unknown> =
    typeof item === "string"
      ? { name: item }
      : item && typeof item === "object" && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : {};
  const name = oneLine(record.name, NAME_MAX);
  if (name === "") return undefined;
  const address = oneLine(record.address, ADDRESS_MAX);
  const note = oneLine(record.note, NOTE_MAX);
  return { name, ...(address ? { address } : {}), ...(note ? { note } : {}) };
}

/** Shared by the tool arguments and the handler's check. Places without a name are dropped; repeats collapse. */
export function normalizePlacesFields(input: Record<string, unknown>): PlacesFields {
  const seen = new Set<string>();
  const places: PlaceFields[] = [];
  for (const item of looseList(input.places, "places.normalize")) {
    const place = placeFromItem(item);
    if (!place) continue;
    const key = foldForMatch(`${place.name}\n${place.address ?? ""}`);
    if (seen.has(key)) continue;
    seen.add(key);
    places.push(place);
    if (places.length === PLACES_MAX) break;
  }
  const title = oneLine(input.title, TITLE_MAX);
  const region = oneLine(input.region, REGION_MAX);
  return { ...(title ? { title } : {}), ...(region ? { region } : {}), places };
}

/**
 * The region parts (`Berlin, Germany` → `Berlin`, `Germany`) the address does
 * not already name, joined again — appended to the address, a part it
 * contains would only repeat itself.
 */
function missingRegion(address: string, region: string | undefined): string {
  if (!region) return "";
  const known = foldForMatch(address);
  return region
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "" && !known.includes(foldForMatch(part)))
    .join(", ");
}

function joinParts(parts: ReadonlyArray<string | undefined>): string {
  return parts.filter((part): part is string => part !== undefined && part !== "").join(", ");
}

export function buildSearchQuery(place: PlaceFields, region: string | undefined): string {
  const address = place.address ?? "";
  return joinParts([place.name, address, missingRegion(address, region)]);
}

/**
 * What a runtime geocoder asks for, best first: the address (plus the region
 * it lacks) names a point more exactly than a business name does, so it leads
 * when there is one; the name plus the whole region is the fallback — and the
 * only query when the place has no address.
 */
export function buildGeocodeQueries(place: PlaceFields, region: string | undefined): string[] {
  const byName = joinParts([place.name, region]);
  if (!place.address) return [byName];
  const byAddress = joinParts([place.address, missingRegion(place.address, region)]);
  return byAddress === byName ? [byName] : [byAddress, byName];
}

export function buildGoogleMapsUrl(searchQuery: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeUriValue(searchQuery)}`;
}

/**
 * `q` is the name; the address (plus the region it lacks) rides as `address`.
 * Without an address the region joins the name — there is nothing to attach it to.
 */
export function buildAppleMapsUrl(place: PlaceFields, region: string | undefined): string {
  if (place.address) {
    const address = joinParts([place.address, missingRegion(place.address, region)]);
    return `https://maps.apple.com/?q=${encodeUriValue(place.name)}&address=${encodeUriValue(address)}`;
  }
  return `https://maps.apple.com/?q=${encodeUriValue(joinParts([place.name, region]))}`;
}

export function buildPlacesPresentation(fields: PlacesFields): PlacesPresentation {
  const places = fields.places.map((place) => {
    const searchQuery = buildSearchQuery(place, fields.region);
    return {
      ...place,
      searchQuery,
      appleMapsUrl: buildAppleMapsUrl(place, fields.region),
      googleMapsUrl: buildGoogleMapsUrl(searchQuery)
    };
  });
  return {
    ...(fields.title ? { title: fields.title } : {}),
    ...(fields.region ? { region: fields.region } : {}),
    places
  };
}

/** Undefined when the call names no place. */
export function placesFromArgs(args: Record<string, unknown>): PlacesPresentation | undefined {
  const fields = normalizePlacesFields(args);
  return fields.places.length > 0 ? buildPlacesPresentation(fields) : undefined;
}

/** Presentation fields `show_places` adds to its step (empty for every other tool). */
export function placesToolPresentationFields(
  toolName: string,
  args: Record<string, unknown>
): { places?: PlacesPresentation } {
  if (toolName !== "show_places") return {};
  const places = placesFromArgs(args);
  return places ? { places } : {};
}
