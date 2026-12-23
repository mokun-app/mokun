/**
 * The category filter (Swift `categoryFilter`): one chip per category that holds memories. Pressing the
 * selected chip shows everything again, so there is no "All" chip.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { FilterChip } from "../../ui/primitives/FilterChip.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { categoryPluralLabel, memoryCategoryColor, memoryCategoryGlyph } from "./memory-model.js";

export function MemoryFilterBar({
  mode,
  counts,
  selected,
  onSelect
}: {
  mode: ThemeMode;
  counts: ReadonlyArray<readonly [string, number]>;
  selected: string | null;
  onSelect: (category: string | null) => void;
}): JSX.Element | null {
  if (counts.length === 0) return null;
  return (
    <div
      role="radiogroup"
      aria-label={uiText("memory.filter.categories")}
      style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
    >
      {counts.map(([category, count]) => (
        <FilterChip
          key={category}
          mode={mode}
          glyph={
            <span style={{ display: "inline-flex", color: memoryCategoryColor(category, mode) }}>
              <PhosphorGlyph id={memoryCategoryGlyph(category)} size={iconSizes.inline} />
            </span>
          }
          title={categoryPluralLabel(category)}
          count={count}
          selected={category === selected}
          clearLabel={uiText("memory.filter.showAll")}
          onSelect={(on) => onSelect(on ? category : null)}
        />
      ))}
    </div>
  );
}
