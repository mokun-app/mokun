/**
 * What a host accepts in images per request. Served images stay in the history
 * byte for byte, so a long chat grows until a host turns the request away;
 * `history-image-aging.ts` drops the oldest ones before that.
 */

import {
  hostnameOf,
  isAnthropicApiEndpoint,
  isDashscopeCompatEndpoint,
  isFireworksEndpoint,
  isGeminiEndpoint,
  isGroqEndpoint
} from "./remote-host-detect.js";

export interface HostImageLimits {
  /** Data-URL characters of all images together. */
  wireChars: number;
  maxImages?: number;
}

/** Share of a host's request limit that images may fill; the rest is text and tools. @provenance design */
const IMAGE_SHARE = 0.75;

/** Chars allowed on a host that documents no limit: bodies of 19-21 MB were served without error. @provenance measured */
const DEFAULT_WIRE_CHARS = 24_000_000;

const MB = 1_000_000; // @provenance derived

type HostRow = readonly [
  matches: (provider: string | undefined, baseUrl: string) => boolean,
  limits: HostImageLimits
];

/** Documented request limits, where they differ from the default. */
const HOST_ROWS: readonly HostRow[] = [
  // 128 MB per request; images go up once as files, so this bounds only the inline fallback.
  [(_provider, url) => isAnthropicApiEndpoint(url), { wireChars: 128 * MB * IMAGE_SHARE }],
  // 10 MiB per request, 10 images on a paid plan.
  [
    (_provider, url) => /(?:^|\.)cerebras\.ai$/.test(hostnameOf(url)),
    { wireChars: 10 * MB * IMAGE_SHARE, maxImages: 10 }
  ],
  // All base64 images together under 10 MB.
  [isFireworksEndpoint, { wireChars: 9 * MB }],
  // 20 MB per request, 3 to 5 images depending on the model.
  [isGroqEndpoint, { wireChars: 20 * MB * IMAGE_SHARE, maxImages: 3 }],
  // 20 MB inline in one guide, 100 MB in another: the smaller one.
  [isGeminiEndpoint, { wireChars: 20 * MB * IMAGE_SHARE }],
  // 16 MiB on the public DashScope domain.
  [isDashscopeCompatEndpoint, { wireChars: 16 * MB * IMAGE_SHARE }]
];

export function hostImageLimits(
  provider: string | undefined,
  baseUrl: string | undefined
): HostImageLimits {
  const row = baseUrl ? HOST_ROWS.find(([matches]) => matches(provider, baseUrl)) : undefined;
  return row ? row[1] : { wireChars: DEFAULT_WIRE_CHARS };
}
