/**
 * Project appearance pickers: the Phosphor icon catalog and the soft color
 * palette. Selection is controlled; ids are validated by the appearance plane.
 */

import type { JSX } from "react";
import {
  PROJECT_COLORS,
  PROJECT_ICON_CATALOG,
  projectColorHex
} from "../../domain/project-appearance.js";
import { paletteFor, radii, type ThemeMode, tileSizes, iconSizes } from "../../ui/theme/tokens.js";
import { ProjectBadge } from "./ProjectBadge.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ProjectIconPickerProps {
  mode: ThemeMode;
  selected: string;
  colorId: string;
  onSelect: (iconId: string) => void;
}

export function ProjectIconPicker({
  mode,
  selected,
  colorId,
  onSelect
}: ProjectIconPickerProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="radiogroup"
      aria-label={uiText("projects.appearance.icon")}
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(40px, 1fr))",
        gap: 8,
        maxHeight: 180,
        overflowY: "auto",
        padding: 8,
        border: `1px solid ${palette.borderSoft}`,
        borderRadius: radii.row
      }}
    >
      {PROJECT_ICON_CATALOG.map((entry) => {
        const active = entry.id === selected;
        return (
          <button
            key={entry.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={entry.label}
            title={entry.label}
            onClick={() => onSelect(entry.id)}
            style={{
              display: "flex",
              justifyContent: "center",
              padding: 2,
              borderRadius: radii.row,
              border: active ? `2px solid ${palette.accentFill}` : "2px solid transparent"
            }}
          >
            <ProjectBadge
              mode={mode}
              iconId={entry.id}
              colorId={colorId}
              size={tileSizes.md}
              glyphSize={iconSizes.control}
            />
          </button>
        );
      })}
    </div>
  );
}

export interface ProjectColorPickerProps {
  mode: ThemeMode;
  selected: string;
  onSelect: (colorId: string) => void;
}

export function ProjectColorPicker({
  mode,
  selected,
  onSelect
}: ProjectColorPickerProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="radiogroup"
      aria-label={uiText("projects.appearance.color")}
      style={{ display: "flex", gap: 8 }}
    >
      {PROJECT_COLORS.map((entry) => {
        const active = entry.id === selected;
        return (
          <button
            key={entry.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={entry.label}
            title={entry.label}
            onClick={() => onSelect(entry.id)}
            style={{
              width: 28,
              height: 28,
              borderRadius: radii.pill,
              background: projectColorHex(entry.id, mode),
              border: active ? `2px solid ${palette.ink}` : `1px solid ${palette.borderSoft}`
            }}
          />
        );
      })}
    </div>
  );
}
