/**
 * The text ladder of a content panel as CSS: a tier's size, weight, line height and ink.
 * The table is `hierarchyTiers` (type-roles.ts); layout of the panel lists is `panelListMetrics`.
 */

import type { CSSProperties } from "react";
import {
  hierarchyTiers,
  lineHeights,
  paletteFor,
  sizeStyle,
  type HierarchyInk,
  type HierarchyTierName,
  type ThemeMode,
  type WeightName
} from "./tokens";

/** Layout of a content panel's sections — Swift `MokunPanelListMetrics`. */
export const panelListMetrics = {
  /** Air above and below a section's hairline. @provenance design */
  sectionPadding: 18,
  /** A section header and the links that read like one. @provenance design */
  headerHeight: 28,
  /** @provenance design */
  rowMinHeight: 40
} as const;

/** A weight or ink replaces the tier's own for one value beside its text (a header's count, a plan step's state). */
export interface TierOverride {
  weight?: WeightName;
  ink?: HierarchyInk;
}

export function tierStyle(
  mode: ThemeMode,
  tier: HierarchyTierName,
  override: TierOverride = {}
): CSSProperties {
  const spec = hierarchyTiers[tier];
  return {
    ...sizeStyle(spec.role, override.weight ?? spec.weight),
    lineHeight: lineHeights[spec.role],
    color: paletteFor(mode)[override.ink ?? spec.ink]
  };
}
