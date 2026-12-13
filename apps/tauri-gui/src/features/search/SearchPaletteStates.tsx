/**
 * The palette's two full-height states: nothing matched and the search itself
 * failed. Each is a centered block — icon, what happened, and the button that
 * moves on. The buttons never take focus from the field.
 */

import type { JSX, ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";

function Block(props: {
  mode: ThemeMode;
  glyph: string;
  title: string;
  detail?: string | undefined;
  button?: { label: string; onClick: () => void } | undefined;
  children?: ReactNode;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      role="status"
      onMouseDown={(event) => event.preventDefault()}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 6,
        padding: "20px 24px 12px",
        textAlign: "center"
      }}
    >
      <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
        <PhosphorGlyph id={props.glyph} size={iconSizes.hero} />
      </span>
      <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>{props.title}</span>
      {props.detail ? (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>{props.detail}</span>
      ) : null}
      {props.button ? (
        <div style={{ paddingTop: 6 }}>
          <Button
            mode={props.mode}
            variant="secondary"
            size="compact"
            tabIndex={-1}
            onClick={props.button.onClick}
          >
            {props.button.label}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function NoResults(props: {
  mode: ThemeMode;
  query: string;
  /** Outside "everywhere": the line saying where was searched, and the way out. */
  narrowed: "workspace" | "archived" | null;
  workspaceLabel: string | null;
  onSearchEverywhere: (() => void) | null;
}): JSX.Element {
  const detail =
    props.narrowed === "workspace"
      ? uiText("nav.search.noResultsWorkspace", { name: props.workspaceLabel ?? "" })
      : props.narrowed === "archived"
        ? uiText("nav.search.noResultsArchive")
        : undefined;
  return (
    <Block
      mode={props.mode}
      glyph="magnifying-glass"
      title={uiText("nav.search.noResults", { query: props.query })}
      detail={detail}
      button={
        props.narrowed && props.onSearchEverywhere
          ? { label: uiText("nav.search.searchEverywhere"), onClick: props.onSearchEverywhere }
          : undefined
      }
    />
  );
}

export function SearchError(props: {
  mode: ThemeMode;
  /** The failure's own words; null when the title says it all. */
  message: string | null;
  onRetry: () => void;
}): JSX.Element {
  return (
    <Block
      mode={props.mode}
      glyph="warning"
      title={uiText("nav.search.errorTitle")}
      detail={props.message ?? undefined}
      button={{ label: uiText("nav.search.retry"), onClick: props.onRetry }}
    />
  );
}
