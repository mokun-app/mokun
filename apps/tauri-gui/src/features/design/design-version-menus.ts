/** The page field menu's rows about a second version: asking for one, and comparing with another page. Pure. */

import { designPageId, type DesignPreviewUnit } from "../../domain/design-catalog.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { uiText } from "../../i18n/ui-text.js";
import { designPageName } from "./design-preview-menus.js";

export function versionMenuEntries(input: {
  units: readonly DesignPreviewUnit[];
  selectedPageId: string | null;
  /** Why a second version cannot be asked for now; null: it can. */
  waits: string | null;
  onSecondVersion: () => void;
  onCompare: (pageId: string) => void;
}): MenuEntry[] {
  if (!input.selectedPageId) return [];
  const others = input.units
    .flatMap((unit) => unit.pages)
    .filter((page) => designPageId(page) !== input.selectedPageId);
  const only = others.length === 1 ? others[0] : undefined;
  const compare: MenuEntry[] = only
    ? [
        {
          kind: "item",
          id: "compare",
          label: uiText("design.menus.compareWith"),
          onSelect: () => input.onCompare(designPageId(only))
        }
      ]
    : others.length === 0
      ? []
      : [
          { kind: "header", id: "compare:header", label: uiText("design.menus.compareWith") },
          ...others.map((page): MenuEntry => ({
            kind: "item",
            id: `compare:${designPageId(page)}`,
            label: designPageName(page),
            onSelect: () => input.onCompare(designPageId(page))
          }))
        ];
  return [
    { kind: "separator", id: "version" },
    ...(input.waits
      ? [{ kind: "header" as const, id: "version:waits", label: input.waits, note: true }]
      : []),
    {
      kind: "item",
      id: "second-version",
      label: uiText("design.menus.secondVersion"),
      disabled: input.waits !== null,
      onSelect: input.onSecondVersion
    },
    ...compare
  ];
}
