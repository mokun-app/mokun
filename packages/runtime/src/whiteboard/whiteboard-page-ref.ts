/**
 * The `page` element's reference grammar: a design page named the way the
 * preview route names it, `<sessionId>/artifacts/<folder>/<page>.html`. A
 * board holds this string and a box — never the page's markup — so a page
 * that changes shows its new thumbnail and one that is gone is reported.
 * Browser-safe (the editor core bundles it).
 */

import { DESIGN_DEVICE_PRESETS, type DesignDevice } from "../contracts/design-devices.js";
import { WHITEBOARD_LIMITS, type WhiteboardBox } from "./whiteboard-spec-types.js";

/**
 * Height of the title strip inside a page element, above its picture.
 * @provenance design
 */
export const WHITEBOARD_PAGE_HEADER_PX = 28;

const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const PAGE_FILE_RE = /\.html?$/i;

export interface WhiteboardPageRef {
  /** The chat whose folder holds the page. */
  sessionId: string;
  /** Session ref (`artifacts/<folder>/<page>.html`). */
  ref: string;
}

/** The ref a string names; undefined for anything that is not an `artifacts/` HTML page of a chat. */
export function parseWhiteboardPage(value: unknown): WhiteboardPageRef | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!text || text.length > WHITEBOARD_LIMITS.pageRefChars) return undefined;
  const slashAt = text.indexOf("/");
  if (slashAt < 0) return undefined;
  const sessionId = text.slice(0, slashAt);
  const ref = text.slice(slashAt + 1);
  if (!SESSION_ID_RE.test(sessionId) || !PAGE_FILE_RE.test(ref)) return undefined;
  const segments = ref.split("/");
  if (segments[0] !== "artifacts" || segments.length < 2) return undefined;
  // Dot segments cannot be previewed (hidden folders, `..`), nor can odd characters survive a URL.
  if (segments.some((segment) => !segment || segment.startsWith(".") || /[\\?#\s]/.test(segment)))
    return undefined;
  return { sessionId, ref };
}

export function formatWhiteboardPage(page: WhiteboardPageRef): string {
  return `${page.sessionId}/${page.ref}`;
}

/** The name a page element shows when it has no title: the file name without its extension. */
export function whiteboardPageName(page: string): string {
  const file = page.slice(page.lastIndexOf("/") + 1);
  return file.replace(PAGE_FILE_RE, "");
}

/**
 * Longest side of a freshly placed page element's picture.
 * @provenance design
 */
const PAGE_TILE_LONG_SIDE = 340;
/**
 * A phone page is drawn no larger than this share of its CSS size.
 * @provenance design
 */
const PAGE_TILE_MAX_SCALE = 0.4;
/** The picture shape when no device is named: the thumbnail's own 16:10. */
const FIT_PICTURE = { width: 340, height: 213 };

/** Size of a new page element: the device's shape under the title strip. */
export function defaultPageBox(
  device: Exclude<DesignDevice, "fit"> | undefined
): Pick<WhiteboardBox, "width" | "height"> {
  const preset = device ? DESIGN_DEVICE_PRESETS[device] : undefined;
  if (!preset) return { ...FIT_PICTURE, height: FIT_PICTURE.height + WHITEBOARD_PAGE_HEADER_PX };
  const scale = Math.min(
    PAGE_TILE_MAX_SCALE,
    PAGE_TILE_LONG_SIDE / Math.max(preset.width, preset.height)
  );
  return {
    width: Math.round(preset.width * scale),
    height: Math.round(preset.height * scale) + WHITEBOARD_PAGE_HEADER_PX
  };
}
