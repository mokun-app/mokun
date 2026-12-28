/**
 * The result list above the stacked matching panes (Swift
 * `settingsSearchResults`): matching rows of the app level, then a section of
 * the open project's rows that lands on its pane with the query cleared.
 */

import type { JSX } from "react";
import { CUSTOMIZE_PANES } from "../../application/shell-modal.js";
import { projectGroupLabel } from "../../application/settings-destination.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  weights,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { SETTINGS_PAGE_MAX_WIDTH } from "./settings-metrics.js";
import type { CustomizeSearchHit } from "./customize-search-index.js";
import type { SettingsSearchHit } from "./settings-search-index.js";

/** Result rows listed before "Showing first …" (Swift `searchHits.prefix(24)`). @provenance cap */
const MAX_ROW_HITS = 24;

interface ResultRow {
  key: string;
  glyph: string;
  title: string;
  place: string;
  subtitle: string | null;
  onOpen: () => void;
}

export function SettingsSearchResults({
  mode,
  categories,
  hits,
  projectHits,
  projectName,
  onOpenHit,
  onOpenProjectHit
}: {
  mode: ThemeMode;
  categories: ReadonlyArray<{ id: string; label: string; glyph: string }>;
  hits: readonly SettingsSearchHit[];
  projectHits: readonly CustomizeSearchHit[];
  projectName: string | null;
  onOpenHit: (hit: SettingsSearchHit) => void;
  onOpenProjectHit: (hit: CustomizeSearchHit) => void;
}): JSX.Element {
  const palette = paletteFor(mode);

  const resultRow = (row: ResultRow): JSX.Element => (
    <button
      key={row.key}
      type="button"
      onClick={row.onOpen}
      className="cx-hover-row"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: 36,
        padding: "12px 16px",
        borderRadius: radii.card,
        textAlign: "start",
        background: palette.panelBackground,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.82)}`
      }}
    >
      <span
        style={{
          width: 20,
          display: "inline-flex",
          justifyContent: "center",
          color: palette.accent
        }}
      >
        <PhosphorGlyph id={row.glyph} size={iconSizes.control} />
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>{row.title}</span>
        <span
          style={{
            ...sizeStyle("bodySmall"),
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          <span style={{ fontWeight: weights.semibold, color: palette.accent }}>{row.place}</span>
          {row.subtitle ? (
            <span style={{ color: palette.inkMuted }}>{` · ${row.subtitle}`}</span>
          ) : null}
        </span>
      </span>
      <span style={{ display: "inline-flex", color: palette.inkMuted }}>
        <PhosphorGlyph id="caret-right" size={iconSizes.tiny} />
      </span>
    </button>
  );

  const heading = (text: string, top = 0): JSX.Element => (
    <span
      style={{
        ...sizeStyle("bodySmall", "semibold"),
        color: palette.inkSecondary,
        padding: "0 4px",
        paddingTop: top
      }}
    >
      {text}
    </span>
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        paddingBottom: 8,
        width: "100%",
        maxWidth: SETTINGS_PAGE_MAX_WIDTH
      }}
    >
      {heading(
        hits.length === 0
          ? uiText("settings.view.noMatching")
          : uiText("settings.view.matching", { count: hits.length })
      )}
      {hits.slice(0, MAX_ROW_HITS).map((hit) => {
        const category = categories.find((entry) => entry.id === hit.category);
        return resultRow({
          key: hit.id,
          glyph: category?.glyph ?? "gear",
          title: hit.title,
          place: category?.label ?? hit.category,
          subtitle: hit.subtitle,
          onOpen: () => onOpenHit(hit)
        });
      })}
      {hits.length > MAX_ROW_HITS ? (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
          {uiText("settings.view.showingFirst", { shown: MAX_ROW_HITS, total: hits.length })}
        </span>
      ) : null}
      {projectHits.length > 0 ? (
        <>
          {heading(projectGroupLabel(projectName), 16)}
          {projectHits.map((hit) =>
            resultRow({
              key: hit.id,
              glyph: CUSTOMIZE_PANES[hit.pane].glyph,
              title: hit.title,
              place: uiText("settings.projectGroup.place", {
                pane: CUSTOMIZE_PANES[hit.pane].title
              }),
              subtitle: hit.subtitle,
              onOpen: () => onOpenProjectHit(hit)
            })
          )}
        </>
      ) : null}
    </div>
  );
}
