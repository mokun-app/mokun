/**
 * The design-system picker's sections: the user's own imports first, then the
 * pack's systems — one list with systems of the same upstream category next to
 * each other (the card names its category). Pure: the runtime owns the
 * catalog, this only lays it out.
 */

import type { DesignSystemView } from "./design-catalog.js";
import { uiText } from "../i18n/ui-text.js";

export interface DesignSystemSection {
  id: "yours" | "style";
  label: string;
  /** In the pack's order, a category's systems together (first appearance decides). */
  systems: DesignSystemView[];
  count: number;
}

/** Imports (kept in order) and the pack's systems (grouped by category); empty ones left out. */
export function groupDesignSystems(systems: readonly DesignSystemView[]): DesignSystemSection[] {
  const yours = systems.filter((system) => system.imported);
  const byCategory = new Map<string, DesignSystemView[]>();
  for (const system of systems) {
    if (system.imported) continue;
    const key = system.category.trim();
    byCategory.set(key, [...(byCategory.get(key) ?? []), system]);
  }
  const style = [...byCategory.values()].flat();
  const sections: DesignSystemSection[] = [
    {
      id: "yours",
      label: uiText("app.domain.designSystems.yours"),
      count: yours.length,
      systems: yours
    },
    {
      id: "style",
      label: uiText("app.domain.designSystems.style"),
      count: style.length,
      systems: style
    }
  ];
  return sections.filter((section) => section.count > 0);
}
