/**
 * The one Phosphor icon resolver. Models write icons in every shape — bare
 * (`users`), class tokens (`ph ph-users`, `ph-bold ph-users`), Tabler
 * (`ti-trending-up`), sister-library spellings (`home`, `settings`) and
 * typos. The write-time HTML repair (`artifact-html-prepare.ts`) resolves
 * through here, so a shipped artifact never carries a dead icon class and a
 * valid name is never thrown away for a role fallback. Do not add a local
 * alias table elsewhere.
 */

import { PHOSPHOR_ICON_NAMES, PHOSPHOR_WEIGHT_CLASSES } from "./phosphor-icon-names.generated.js";

/** Safe generic icon used when a guessed name is too garbled to map. */
export const PHOSPHOR_FALLBACK_ICON = "ph-circle";

/**
 * Bare spellings models reach for that Phosphor names differently (Tabler,
 * Lucide, Material, plain English). Checked after the exact name, before
 * fuzzy matching. Values must be real icons (pinned by the test).
 */
const PHOSPHOR_ALIASES: Record<string, string> = {
  account: "ph-user",
  add: "ph-plus",
  alert: "ph-warning",
  "alert-circle": "ph-warning-circle",
  "alert-triangle": "ph-warning",
  architecture: "ph-buildings",
  "arrows-sort": "ph-arrows-down-up",
  art: "ph-palette",
  "bar-chart": "ph-chart-bar",
  beach: "ph-beach-ball",
  "bed-double": "ph-bed",
  bolt: "ph-lightning",
  booking: "ph-arrow-square-out",
  bowl: "ph-bowl-food",
  building: "ph-buildings",
  "building-arch": "ph-bank",
  "building-bank": "ph-bank",
  "building-pavilion": "ph-bank",
  bulb: "ph-lightbulb",
  cart: "ph-shopping-cart",
  chart: "ph-chart-bar",
  "circle-check": "ph-check-circle",
  close: "ph-x",
  cog: "ph-gear",
  comment: "ph-chat-circle",
  compare: "ph-arrows-left-right",
  dashboard: "ph-gauge",
  data: "ph-database",
  delete: "ph-trash",
  detail: "ph-text-align-left",
  "device-desktop": "ph-desktop",
  dollar: "ph-currency-dollar",
  "dollar-sign": "ph-currency-dollar",
  download: "ph-download-simple",
  droplet: "ph-drop",
  edit: "ph-pencil-simple",
  email: "ph-envelope",
  error: "ph-warning-circle",
  euro: "ph-currency-eur",
  "euro-sign": "ph-currency-eur",
  "external-link": "ph-arrow-square-out",
  ferry: "ph-boat",
  filter: "ph-funnel",
  flash: "ph-lightning",
  food: "ph-fork-knife",
  gallery: "ph-images",
  grid: "ph-squares-four",
  growth: "ph-trend-up",
  hamburger: "ph-list",
  home: "ph-house",
  hotel: "ph-bed",
  "info-circle": "ph-info",
  kitchen: "ph-fork-knife",
  "layout-grid": "ph-squares-four",
  "layout-list": "ph-list-bullets",
  "line-chart": "ph-chart-line",
  "list-check": "ph-check-square",
  location: "ph-map-pin",
  mail: "ph-envelope",
  map: "ph-map-trifold",
  menu: "ph-list",
  message: "ph-chat-circle",
  "mood-smile": "ph-smiley",
  museum: "ph-bank",
  note: "ph-note",
  notes: "ph-note",
  notification: "ph-bell",
  overview: "ph-compass",
  people: "ph-users",
  photo: "ph-image",
  picture: "ph-image",
  "pie-chart": "ph-chart-pie",
  pin: "ph-map-pin",
  plane: "ph-airplane",
  point: "ph-dot-outline",
  pot: "ph-cooking-pot",
  profile: "ph-user-circle",
  rain: "ph-cloud-rain",
  refresh: "ph-arrows-clockwise",
  remove: "ph-trash",
  reservation: "ph-calendar-check",
  route: "ph-path",
  scale: "ph-scales",
  search: "ph-magnifying-glass",
  settings: "ph-gear",
  ship: "ph-boat",
  shopping: "ph-shopping-cart",
  soup: "ph-bowl-food",
  sparkles: "ph-sparkle",
  success: "ph-check-circle",
  tags: "ph-tag",
  temperature: "ph-thermometer",
  temple: "ph-bank",
  time: "ph-clock",
  timeline: "ph-path",
  "tools-kitchen": "ph-fork-knife",
  torii: "ph-bank",
  travel: "ph-map-trifold",
  trend: "ph-chart-line-up",
  trending: "ph-trend-up",
  "trending-down": "ph-trend-down",
  "trending-up": "ph-trend-up",
  upload: "ph-upload-simple",
  walk: "ph-person-simple-walk",
  "warning-triangle": "ph-warning"
};

/** Trailing variants other libraries append: weights, outline/solid, numbered duplicates. */
const VARIANT_SUFFIX_RE =
  /-(?:thin|light|regular|bold|fill|filled|duotone|outline|outlined|solid|alt|icon|\d+)$/;

function iconKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_.]+/g, "-")
    .replace(/[^a-z0-9-]+/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/** The icon-name token of a model-written value: drops //weight classes and prefixes. */
function iconToken(value: string): string {
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  const named = tokens.filter((token) => {
    const lower = token.toLowerCase();
    return lower !== "ph" && lower !== "ti" && !PHOSPHOR_WEIGHT_CLASSES.has(lower);
  });
  const token = named[named.length - 1] ?? "";
  return iconKey(token.replace(/^(?:ph|ti|tabler|lucide|fa|bi|mdi|icon)[-:]/i, ""));
}

function exactName(bare: string): string | undefined {
  if (!bare) return undefined;
  const name = `ph-${bare}`;
  if (PHOSPHOR_ICON_NAMES.has(name)) return name;
  const alias = PHOSPHOR_ALIASES[bare];
  return alias && PHOSPHOR_ICON_NAMES.has(alias) ? alias : undefined;
}

/**
 * The real Phosphor class for a model-written icon value, or undefined when it
 * names no icon without guessing (exact name, alias, or a variant suffix such
 * as `-fill` / `-2`). Accepts every shape listed in the module comment.
 */
export function phosphorIconName(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  let bare = iconToken(value);
  for (let guard = 0; guard < 3 && bare; guard++) {
    const hit = exactName(bare);
    if (hit) return hit;
    const stripped = bare.replace(VARIANT_SUFFIX_RE, "");
    if (stripped === bare) break;
    bare = stripped;
  }
  return undefined;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n]!;
}

/** Nearest real icon by edit distance, gated so only genuine typos snap. */
export function nearestPhosphorIcon(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const bare = iconToken(value);
  if (bare.length < 3) return undefined;
  let best: string | undefined;
  let bestDist = Infinity;
  for (const candidate of PHOSPHOR_ICON_NAMES) {
    const d = levenshtein(bare, candidate.slice(3));
    if (d < bestDist) {
      bestDist = d;
      best = candidate;
      if (d === 1) break;
    }
  }
  const threshold = Math.max(1, Math.floor(bare.length * 0.34));
  return best && bestDist <= threshold ? best : undefined;
}

export interface PhosphorIconResolution {
  /** True when the token is already a valid icon or a weight class (leave it). */
  ok: boolean;
  /** A valid replacement name when the input was invalid; undefined when ok. */
  repaired?: string;
}

/**
 * Resolve a single `ph-…` class token (write-time HTML repair). Weight classes
 * and valid names pass through; an invalid name is snapped to an alias, a
 * variant, the nearest name, then the safe fallback.
 */
export function resolvePhosphorIcon(token: string): PhosphorIconResolution {
  const name = token.trim().toLowerCase();
  if (!name.startsWith("ph-")) return { ok: true };
  if (PHOSPHOR_WEIGHT_CLASSES.has(name) || PHOSPHOR_ICON_NAMES.has(name)) return { ok: true };
  return {
    ok: false,
    repaired: phosphorIconName(name) ?? nearestPhosphorIcon(name) ?? PHOSPHOR_FALLBACK_ICON
  };
}
