/**
 * `mokun://settings/<pane>` (`contracts/settings-panes.json`): the link an
 * answer about Mokun's settings carries so a click opens that pane. Pure; the
 * href is model output, so only one path segment of letters is a pane link.
 */

import { SETTINGS_NAV } from "./settings-categories.js";

const SETTINGS_LINK = /^mokun:\/\/settings\/([A-Za-z]+)\/?$/i;

/** The pane id a settings link names, or null when `href` is no settings link. */
export function settingsPaneOfLink(href: unknown): string | null {
  if (typeof href !== "string") return null;
  return SETTINGS_LINK.exec(href.trim())?.[1] ?? null;
}

/** The pane to open: the named one when this build offers it, else the first. */
export function settingsPaneToOpen(pane: string): string {
  return SETTINGS_NAV.some((entry) => entry.id === pane) ? pane : (SETTINGS_NAV[0]?.id ?? pane);
}
