/**
 * The dock's notice sections: the runtime is not connected (send is off), the provider is not
 * reachable (neither goes away on a click; the state clearing does it), and the composer-side errors — a failed send, a refused git action — as
 * dismissible rows. The first error leads (with the dock's tabs); the rest wait
 * behind a "+N" that expands them. Runtime-wide failures stay the transcript's banner.
 */

import type { JSX, ReactNode } from "react";
import { useState } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  type ThemeMode,
  radii,
  iconSizes,
  tileSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { useDockSection } from "../interactions/dock-section.js";
import { DockHeader } from "./ComposerDock.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ComposerDockError {
  id: string;
  /** Where it came from: a glyph and a short label ahead of the message. */
  source: { glyph: string; label: string };
  message: string;
  onDismiss: () => void;
}

export function ComposerOfflineNotice({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <div role="status">
      <DockHeader
        mode={mode}
        glyph="warning"
        tone="warning"
        title={uiText("composer.offlineTitle")}
        meta={uiText("composer.offlineHint")}
      />
    </div>
  );
}

export function ComposerProviderNotice({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <div role="status">
      <DockHeader
        mode={mode}
        glyph="warning"
        tone="warning"
        title={uiText("composer.providerDown")}
      />
    </div>
  );
}

function ErrorRow({
  mode,
  error,
  lead
}: {
  mode: ThemeMode;
  error: ComposerDockError;
  /** The first row also carries the dock's tabs and the "+N" toggle. */
  lead?: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="alert"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        minHeight: 32,
        ...sizeStyle("bodySmall")
      }}
    >
      <span
        title={error.source.label}
        style={{ display: "inline-flex", color: palette.danger, flexShrink: 0 }}
      >
        <PhosphorGlyph id={error.source.glyph} size={iconSizes.control} />
      </span>
      <span
        data-selectable=""
        style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", color: palette.ink }}
      >
        {error.message}
      </span>
      {lead}
      <ToolbarButton
        mode={mode}
        label={uiText("interactions.dismiss")}
        glyph="x"
        size={tileSizes.sm}
        onClick={error.onDismiss}
      />
    </div>
  );
}

export function ComposerErrorNotices({
  mode,
  errors
}: {
  mode: ThemeMode;
  errors: ReadonlyArray<ComposerDockError>;
}): JSX.Element | null {
  const [expanded, setExpanded] = useState(false);
  const { tabs } = useDockSection();
  const palette = paletteFor(mode);
  const [first, ...rest] = errors;
  if (!first) return null;
  const lead = (
    <>
      {tabs}
      {rest.length > 0 ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={uiText("composer.moreErrors", { count: rest.length })}
          onClick={() => setExpanded((open) => !open)}
          className="cx-chip"
          style={{
            height: 24,
            padding: "0 8px",
            borderRadius: radii.pill,
            ...sizeStyle("badge", "bold"),
            color: palette.inkSecondary,
            background: palette.panelMuted,
            border: `1px solid ${palette.borderSoft}`
          }}
        >
          +{rest.length}
        </button>
      ) : null}
    </>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <ErrorRow mode={mode} error={first} lead={lead} />
      {expanded ? rest.map((error) => <ErrorRow key={error.id} mode={mode} error={error} />) : null}
    </div>
  );
}
