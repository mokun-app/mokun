/**
 * Which view a design opens in, decided by what it holds (the Mac mirrors the
 * table in `DesignOpenView.swift`): one deck opens on its slides, one page
 * large, one film with its timeline; several pages (a website, variants) or
 * several folders open on the board, where a double-click goes into a page.
 * The deck's strip and the film's timeline are what that page's own content
 * brings, so only the board is a different place to be.
 */

import type { DesignPreviewUnit } from "./design-catalog.js";

export type DesignOpenView = "deck" | "page" | "film" | "board";

/** Null while the design holds no page yet: the empty state stays. */
export function designOpenView(units: readonly DesignPreviewUnit[]): DesignOpenView | null {
  const filled = units.filter((unit) => unit.pages.length > 0);
  const [only] = filled;
  if (!only) return null;
  if (filled.length > 1 || only.pages.length > 1) return "board";
  return only.kind === "deck" ? "deck" : only.kind === "film" ? "film" : "page";
}
