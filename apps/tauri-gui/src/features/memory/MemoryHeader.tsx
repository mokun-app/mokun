/**
 * Memory panel header — Swift `panelHeader`: the "off" line
 * (the count is the All chip's; the title sits in the shell modal header) and (projects only) the "How memory
 * works" popover, add, export, refresh and the clear-all action (it asks first), followed by a
 * hairline.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  layers,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { SectionTitle } from "../../ui/primitives/SectionTitle.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { PaneHeader } from "../../ui/primitives/PaneHeader.js";
import { uiText } from "../../i18n/ui-text.js";
import type { MemoryObservability } from "./memory-model.js";

export interface MemoryHeaderProps {
  mode: ThemeMode;
  memoryDisabled: boolean;
  total: number;
  loading: boolean;
  /** Session maintenance counters (runtime `getMemoryStats`); read when the popover opens. */
  loadStats?: (() => Promise<MemoryObservability | null>) | undefined;
  onAdd: () => void;
  onExport: () => void;
  onRefresh: () => void;
  onClear: () => void;
}

export function MemoryHeader({
  mode,
  memoryDisabled,
  total,
  loading,
  loadStats,
  onAdd,
  onExport,
  onRefresh,
  onClear
}: MemoryHeaderProps): JSX.Element {
  const palette = paletteFor(mode);
  const [infoOpen, setInfoOpen] = useState(false);
  const stats = useMemoryStats(infoOpen, loadStats);
  return (
    <PaneHeader
      mode={mode}
      inset="page"
      actions={
        !memoryDisabled ? (
          <>
            <span style={{ position: "relative", flexShrink: 0 }}>
              <button
                type="button"
                aria-label={uiText("memory.header.howItWorks")}
                aria-expanded={infoOpen}
                title={uiText("memory.header.howItWorks")}
                onClick={() => setInfoOpen((open) => !open)}
                style={{ color: palette.inkSecondary }}
              >
                <PhosphorGlyph id="info" size={iconSizes.control} />
              </button>
              {infoOpen ? (
                <div
                  role="dialog"
                  aria-label={uiText("memory.header.howItWorks")}
                  className="cx-pop-in"
                  style={{
                    position: "absolute",
                    top: "100%",
                    insetInlineEnd: 0,
                    marginTop: 8,
                    width: 320,
                    padding: 14,
                    borderRadius: radii.panel,
                    background: palette.panelBackground,
                    border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
                    boxShadow: `0 14px 40px ${withAlpha(palette.shadowInk, 0.18)}`,
                    zIndex: layers.sticky,
                    display: "flex",
                    flexDirection: "column",
                    gap: 10
                  }}
                >
                  <span style={{ ...sizeStyle("sectionTitle", "semibold"), color: palette.ink }}>
                    {uiText("memory.header.howItWorks")}
                  </span>
                  <span
                    style={{ ...sizeStyle("body"), color: palette.inkSecondary, lineHeight: 1.45 }}
                  >
                    {uiText("memory.header.infoRetrieval")}
                  </span>
                  <span
                    style={{ ...sizeStyle("body"), color: palette.inkSecondary, lineHeight: 1.45 }}
                  >
                    {uiText("memory.header.infoSummaries")}
                  </span>
                  {stats ? <MaintenanceCounters mode={mode} stats={stats} /> : null}
                </div>
              ) : null}
            </span>
            <button
              type="button"
              aria-label={uiText("memory.header.add")}
              title={uiText("memory.header.add")}
              onClick={onAdd}
              style={{ color: palette.inkSecondary, flexShrink: 0 }}
            >
              <PhosphorGlyph id="plus" size={iconSizes.control} />
            </button>
            <button
              type="button"
              aria-label={uiText("memory.header.exportMarkdown")}
              title={uiText("memory.header.exportMarkdown")}
              disabled={loading || total === 0}
              onClick={onExport}
              style={{ color: palette.inkSecondary, flexShrink: 0 }}
            >
              <PhosphorGlyph id="upload-simple" size={iconSizes.control} />
            </button>
            <button
              type="button"
              aria-label={uiText("memory.header.refresh")}
              title={uiText("memory.header.refresh")}
              disabled={loading}
              onClick={onRefresh}
              style={{ color: palette.inkSecondary, flexShrink: 0 }}
            >
              <PhosphorGlyph id="arrow-clockwise" size={iconSizes.control} />
            </button>
            <button
              type="button"
              aria-label={uiText("memory.header.clearAll")}
              title={uiText("memory.header.clearAllTitle")}
              disabled={loading || total === 0}
              onClick={onClear}
              style={{
                color: withAlpha(palette.danger, 0.8),
                flexShrink: 0
              }}
            >
              <PhosphorGlyph id="trash" size={iconSizes.control} />
            </button>
          </>
        ) : null
      }
    >
      {memoryDisabled ? uiText("memory.header.offInChat") : null}
    </PaneHeader>
  );
}

/** The session's maintenance counters, read when the info popover opens. */
function useMemoryStats(
  open: boolean,
  loadStats: (() => Promise<MemoryObservability | null>) | undefined
): MemoryObservability | null {
  const [stats, setStats] = useState<MemoryObservability | null>(null);
  useEffect(() => {
    if (!open || !loadStats) return;
    let cancelled = false;
    void loadStats()
      .then((next) => {
        if (!cancelled) setStats(next);
      })
      .catch(() => {
        if (!cancelled) setStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, loadStats]);
  return stats;
}

function MaintenanceCounters({
  mode,
  stats
}: {
  mode: ThemeMode;
  stats: MemoryObservability;
}): JSX.Element {
  const palette = paletteFor(mode);
  const counters: ReadonlyArray<readonly [string, number]> = [
    [uiText("memory.header.retrieved"), stats.retrievals],
    [uiText("memory.header.written"), stats.writes],
    [uiText("memory.header.merged"), stats.compactedMerges],
    [uiText("memory.header.superseded"), stats.superseded]
  ];
  return (
    <>
      <Divider mode={mode} />
      <SectionTitle mode={mode} as="span">
        {uiText("memory.header.maintenance")}
      </SectionTitle>
      {counters.map(([label, value]) => (
        <div
          key={label}
          style={{
            display: "flex",
            justifyContent: "space-between",
            ...sizeStyle("body"),
            color: palette.inkSecondary
          }}
        >
          <span>{label}</span>
          <span style={{ fontFamily: fontStacks.mono, color: palette.ink }}>{value}</span>
        </div>
      ))}
    </>
  );
}
