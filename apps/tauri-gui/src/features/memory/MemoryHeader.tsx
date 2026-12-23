/**
 * The memory view's toolbar (Swift `toolbar`): the search field, "Add memory" and the info button. Its
 * popover says how memory works and holds the rare actions on the whole list: export, refresh, clear all
 * (which asks first).
 */

import type { JSX, RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { fontStacks, paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { SectionTitle } from "../../ui/primitives/SectionTitle.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { PopoverPanel } from "../../ui/primitives/Popover.js";
import { SearchField } from "../../ui/primitives/TextField.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { buttonSpec } from "../../ui/theme/button-spec.js";
import { uiText } from "../../i18n/ui-text.js";
import type { MemoryObservability } from "./memory-model.js";

/** Width of the "How memory works" popover, as on the Mac. @provenance design */
const INFO_WIDTH = 320;

export interface MemoryHeaderProps {
  mode: ThemeMode;
  query: string;
  onQueryChange: (query: string) => void;
  /** Nothing to export or clear. */
  empty: boolean;
  loading: boolean;
  /** Session maintenance counters (runtime `getMemoryStats`); read when the popover opens. */
  loadStats?: (() => Promise<MemoryObservability | null>) | undefined;
  onAdd: () => void;
  onExport: () => void;
  onRefresh: () => void;
  onClear: () => void;
}

export function MemoryHeader(props: MemoryHeaderProps): JSX.Element {
  const { mode } = props;
  const [infoOpen, setInfoOpen] = useState(false);
  const infoRef = useRef<HTMLDivElement>(null);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <SearchField
        mode={mode}
        size="large"
        fluid
        aria-label={uiText("memory.filter.search")}
        value={props.query}
        placeholder={uiText("memory.filter.searchPlaceholder")}
        onChange={(event) => props.onQueryChange(event.target.value)}
        onClear={() => props.onQueryChange("")}
        clearLabel={uiText("memory.filter.clearSearch")}
      />
      <div ref={infoRef} style={{ position: "relative", display: "flex", gap: 2, flexShrink: 0 }}>
        <ToolbarButton
          mode={mode}
          label={uiText("memory.header.add")}
          glyph="plus"
          onClick={props.onAdd}
        />
        <ToolbarButton
          mode={mode}
          label={uiText("memory.header.howItWorks")}
          glyph="info"
          aria-haspopup="dialog"
          aria-expanded={infoOpen}
          onClick={() => setInfoOpen(!infoOpen)}
        />
        {infoOpen ? (
          <MemoryInfoPopover {...props} anchorRef={infoRef} onClose={() => setInfoOpen(false)} />
        ) : null}
      </div>
    </div>
  );
}

/** What memory is, its counters, and the rare actions on the whole list. */
function MemoryInfoPopover(
  props: MemoryHeaderProps & { anchorRef: RefObject<HTMLElement | null>; onClose: () => void }
): JSX.Element {
  const { mode, onClose } = props;
  const stats = useMemoryStats(props.loadStats);
  const text = { ...sizeStyle("body"), color: paletteFor(mode).inkSecondary };
  return (
    <PopoverPanel
      mode={mode}
      label={uiText("memory.header.howItWorks")}
      width={INFO_WIDTH}
      onClose={onClose}
      anchorRef={props.anchorRef}
      style={{
        top: "100%",
        insetInlineEnd: 0,
        marginTop: 8,
        display: "flex",
        flexDirection: "column",
        gap: 10
      }}
    >
      <SectionTitle mode={mode} as="span">
        {uiText("memory.header.howItWorks")}
      </SectionTitle>
      <span style={text}>{uiText("memory.header.infoRetrieval")}</span>
      <span style={text}>{uiText("memory.header.infoSummaries")}</span>
      {stats ? <MaintenanceCounters mode={mode} stats={stats} /> : null}
      <Divider mode={mode} />
      <ListActions {...props} />
    </PopoverPanel>
  );
}

/** Each closes the popover first: the save and clear dialogs stand alone. */
function ListActions(props: MemoryHeaderProps & { onClose: () => void }): JSX.Element {
  const nothing = props.loading || props.empty;
  const action = (label: string, glyph: string, disabled: boolean, run: () => void) => (
    <ToolbarButton
      mode={props.mode}
      label={label}
      text={label}
      glyph={glyph}
      disabled={disabled}
      onClick={() => {
        props.onClose();
        run();
      }}
    />
  );
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 2,
        // The buttons' own padding: their icons stand on the text's edge.
        marginInlineStart: -buttonSpec.toolbar.labelledPaddingX
      }}
    >
      {action(uiText("memory.header.exportMarkdown"), "upload-simple", nothing, props.onExport)}
      {action(uiText("memory.header.refresh"), "arrow-clockwise", props.loading, props.onRefresh)}
      {action(uiText("memory.header.clearAll"), "trash", nothing, props.onClear)}
    </div>
  );
}

/** The session's maintenance counters, read when the popover opens. */
function useMemoryStats(loadStats: MemoryHeaderProps["loadStats"]): MemoryObservability | null {
  const [stats, setStats] = useState<MemoryObservability | null>(null);
  useEffect(() => {
    if (!loadStats) return;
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
  }, [loadStats]);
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
