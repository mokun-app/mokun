/**
 * Memory filter chrome — Swift `overviewStrip` (All + per-category chips
 * with colored dots and mono counts) and the flat `searchBar`, each followed
 * by a hairline.
 */

import { SearchField } from "../../ui/primitives/TextField.js";
import type { JSX } from "react";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  roleStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { categoryLabel, memoryCategoryColor } from "./memory-model.js";
import { HorizontalStrip } from "../../ui/primitives/HorizontalStrip.js";

export interface MemoryFilterBarProps {
  mode: ThemeMode;
  total: number;
  categoryCounts: ReadonlyArray<readonly [string, number]>;
  selectedCategory: string | null;
  onSelectCategory: (category: string | null) => void;
  query: string;
  onQueryChange: (query: string) => void;
}

export function MemoryFilterBar({
  mode,
  total,
  categoryCounts,
  selectedCategory,
  onSelectCategory,
  query,
  onQueryChange
}: MemoryFilterBarProps): JSX.Element {
  const palette = paletteFor(mode);
  const chip = (
    label: string,
    count: number | null,
    selected: boolean,
    color: string,
    action: () => void,
    key?: string
  ): JSX.Element => (
    <button
      key={key}
      type="button"
      aria-pressed={selected}
      onClick={action}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        borderRadius: radii.pill,
        background: selected ? withAlpha(color, 0.16) : palette.panelBackground,
        border: `1px solid ${selected ? withAlpha(color, 0.5) : withAlpha(palette.borderSoft, 0.6)}`,
        color: selected ? palette.ink : palette.inkSecondary,
        flexShrink: 0
      }}
    >
      <span
        aria-hidden="true"
        style={{ width: 6, height: 6, borderRadius: "50%", background: color }}
      />
      <span style={{ ...roleStyle("body", "medium") }}>{label}</span>
      {count === null ? null : (
        <span
          style={{
            ...roleStyle("caption", "inherit"),
            fontFamily: fontStacks.mono,
            color: palette.inkMuted
          }}
        >
          {count}
        </span>
      )}
    </button>
  );

  return (
    <>
      {/* Overview strip (Swift `overviewStrip`). */}
      <HorizontalStrip gap={6} style={{ padding: "10px 32px", flexShrink: 0 }}>
        {chip(
          uiText("memory.filter.all"),
          total > 0 ? total : null,
          selectedCategory === null,
          palette.accent,
          () => onSelectCategory(null)
        )}
        {categoryCounts
          .filter(([category, count]) => count > 0 || category === selectedCategory)
          .map(([category, count]) =>
            chip(
              categoryLabel(category),
              count,
              selectedCategory === category,
              memoryCategoryColor(category, mode),
              () => onSelectCategory(selectedCategory === category ? null : category),
              category
            )
          )}
      </HorizontalStrip>

      {/* Search bar (Swift `searchBar` — flat, boxed list below). */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "10px 32px",
          flexShrink: 0
        }}
      >
        <SearchField
          mode={mode}
          size="large"
          fluid
          aria-label={uiText("memory.filter.search")}
          value={query}
          placeholder={uiText("memory.filter.searchPlaceholder")}
          onChange={(event) => onQueryChange(event.target.value)}
          onClear={() => onQueryChange("")}
          clearLabel={uiText("memory.filter.clearSearch")}
        />
      </div>
    </>
  );
}
