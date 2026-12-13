/**
 * The dock above the composer card: the one place for whatever waits on the
 * user. `composer-dock.ts` orders the sections; only the top one (or the one
 * picked in the header) is open, the rest are tabs in its header. Every
 * section stays mounted while hidden so a half-typed answer survives a switch.
 * Height is capped at 40 % of the window, scrolling inside.
 */

import type { JSX, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  weights,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { DockSectionProvider, useDockSection } from "../interactions/dock-section.js";
import { resolveDock, type DockKind } from "./composer-dock.js";
import { uiText } from "../../i18n/ui-text.js";

export interface DockTab {
  glyph: string;
  label: string;
  /** A number, or a ready-made figure such as "2/5". */
  count?: number | string | undefined;
  tone?: "danger" | undefined;
  /** Glyph and count only; the label stays the accessible name. */
  compact?: boolean | undefined;
}

export interface DockSection {
  tab: DockTab;
  /** A one-line section: tighter padding than a card-like one. */
  dense?: boolean | undefined;
  body: ReactNode;
}

export type DockSections = Partial<Record<DockKind, DockSection>>;

function DockTabPill({
  mode,
  tab,
  onPick
}: {
  mode: ThemeMode;
  tab: DockTab;
  onPick: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const danger = tab.tone === "danger";
  const name = tab.count ? `${tab.label} ${tab.count}` : tab.label;
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      onClick={onPick}
      className="cx-chip"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        height: 24,
        padding: "0 8px",
        borderRadius: radii.pill,
        border: `1px solid ${danger ? withAlpha(palette.danger, 0.32) : palette.borderSoft}`,
        background: danger ? withAlpha(palette.danger, 0.1) : palette.panelBackground,
        color: danger ? palette.danger : palette.inkSecondary,
        fontFamily: fontStacks.chrome,
        ...sizeStyle("badge", "semibold")
      }}
    >
      <PhosphorGlyph id={tab.glyph} size={iconSizes.tiny} />
      {tab.compact ? null : <span>{tab.label}</span>}
      {tab.count ? <span>{tab.count}</span> : null}
    </button>
  );
}

/** The header row every section shares: glyph, title, meta, then the other sections' tabs. */
export function DockHeader({
  mode,
  glyph,
  title,
  meta,
  trailing,
  tone
}: {
  mode: ThemeMode;
  glyph: string;
  title: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
  tone?: "warning" | "danger";
}): JSX.Element {
  const palette = paletteFor(mode);
  const { tabs } = useDockSection();
  const lead = tone === "danger" ? palette.danger : tone === "warning" ? palette.warning : null;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        minHeight: 28,
        ...sizeStyle("bodySmall"),
        color: palette.inkSecondary
      }}
    >
      <span aria-hidden="true" style={{ display: "inline-flex", color: lead ?? "inherit" }}>
        <PhosphorGlyph id={glyph} size={iconSizes.title} />
      </span>
      <b style={{ color: palette.ink, fontWeight: weights.bold }}>{title}</b>
      {meta ? (
        <span
          style={{ minWidth: 0, color: palette.inkMuted, ...sizeStyle("caption") }}
          className="cx-bar-text"
        >
          {meta}
        </span>
      ) : null}
      <span style={{ marginInlineStart: "auto", display: "inline-flex", gap: 6 }}>{tabs}</span>
      {trailing}
    </div>
  );
}

export function ComposerDock({
  mode,
  sections
}: {
  mode: ThemeMode;
  sections: DockSections;
}): JSX.Element | null {
  const [picked, setPicked] = useState<DockKind | null>(null);
  // The key set decides the order; section bodies change every render.
  const kinds = Object.keys(sections).sort().join(",");
  const present = useMemo(
    () => new Set(kinds === "" ? [] : (kinds.split(",") as DockKind[])),
    [kinds]
  );
  const { order, active } = resolveDock(present, picked);
  // A more urgent section arriving takes the dock back from a picked tab.
  const top = order[0] ?? null;
  useEffect(() => setPicked(null), [top]);
  if (active === null) return null;

  return (
    <div
      role="region"
      aria-live="polite"
      aria-label={uiText("composer.dockLabel")}
      data-composer-dock={active}
      className="cx-composer-dock cx-pop-in"
    >
      {order.map((kind) => {
        const section = sections[kind];
        if (!section) return null;
        const tabs = order
          .filter((other) => other !== kind)
          .map((other) => {
            const tab = sections[other]?.tab;
            return tab ? (
              <DockTabPill key={other} mode={mode} tab={tab} onPick={() => setPicked(other)} />
            ) : null;
          });
        return (
          <div
            key={kind}
            hidden={kind !== active}
            style={{ padding: section.dense ? "4px 12px" : "10px 12px 12px" }}
          >
            <DockSectionProvider value={{ active: kind === active, tabs }}>
              {section.body}
            </DockSectionProvider>
          </div>
        );
      })}
    </div>
  );
}
