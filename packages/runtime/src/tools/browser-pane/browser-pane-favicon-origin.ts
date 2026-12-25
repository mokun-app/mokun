import { noteSuppressedError } from "../../utils/unknown-error.js";
import { localOriginKey } from "./browser-pane-dev-origins.js";

/**
 * The key a page's icon is cached under: its origin, with the loopback
 * spellings of a local dev server as one. Null for pages that have no icon
 * (files, blank tabs, errors).
 */
export function faviconOriginKey(url: string): string | null {
  const local = localOriginKey(url);
  if (local) return local;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.origin : null;
  } catch (error) {
    noteSuppressedError("browser-pane-favicon-origin.originKey", error, "probe");
    return null;
  }
}
