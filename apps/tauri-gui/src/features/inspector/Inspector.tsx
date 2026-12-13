/**
 * Right inspector shell: a 44 px header — the open slot's name as title, the slots as quiet icon
 * buttons on the right — a hairline, then the active panel slot. Panels render their own content;
 * this shell owns slot order, selection, the unread dot and accessibility wiring only.
 *
 * The header shows the surface's slots (`inspector-slots.ts`: Code four, Chat three plus
 * Background while shell work exists). A slot without content is dimmed and disabled; a lone slot
 * is just the title.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import { memo, type JSX, type ReactNode } from "react";
import {
  inspectorPanelLabel,
  inspectorSlots,
  type InspectorPanel,
  type InspectorSurface,
  type InspectorTabAvailability
} from "../../application/inspector-slots.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { INSPECTOR_HEADER } from "../shell/MainShell.js";
import { InspectorSlotButton } from "./InspectorSlotButton.js";

export interface InspectorProps {
  mode: ThemeMode;
  /** Runtime surface — decides the default slot. */
  surface?: InspectorSurface;
  availability?: InspectorTabAvailability;
  activePanel: InspectorPanel | null;
  onSelectPanel: (panel: InspectorPanel) => void;
  /** Panel content per slot; a slot without content renders an empty body. */
  panels: Partial<Record<InspectorPanel, ReactNode>>;
  /** Unread dot per slot (shown only while the slot is not selected). */
  unread?: Partial<Record<InspectorPanel, boolean>>;
  /** Running count per slot (running agents, running background tasks); zero or absent shows none. */
  badges?: Partial<Record<InspectorPanel, number>>;
}

/** One row of 28 px buttons with 8 px air, under the card's top inset (Swift `RightInspectorMetrics`). */
const HEADER_HEIGHT = INSPECTOR_HEADER.height;

export const NO_AVAILABILITY: InspectorTabAvailability = {
  folderAvailable: false,
  gitAvailable: false,
  agentsAvailable: false,
  runLogAvailable: false
};

function InspectorView({
  mode,
  surface = "code",
  availability = NO_AVAILABILITY,
  activePanel,
  onSelectPanel,
  panels,
  unread = {},
  badges = {}
}: InspectorProps): JSX.Element {
  const slots = inspectorSlots(availability, surface, activePanel);
  const shown = slots.find((slot) => slot.selected)?.panel ?? "overview";
  return (
    <section
      aria-label={uiText("inspector.label")}
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        boxSizing: "border-box",
        paddingTop: INSPECTOR_HEADER.topInset
      }}
    >
      <div
        style={{
          height: HEADER_HEIGHT,
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "0 10px 0 16px",
          boxSizing: "border-box",
          flexShrink: 0
        }}
      >
        <h2
          style={{
            flex: 1,
            minWidth: 0,
            margin: 0,
            ...tierStyle(mode, "title"),
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {inspectorPanelLabel(shown)}
        </h2>
        {slots.length > 1 ? (
          <div
            role="tablist"
            aria-label={uiText("inspector.panelsLabel")}
            style={{ display: "flex", gap: 2, flexShrink: 0 }}
          >
            {slots.map((slot) => (
              <InspectorSlotButton
                key={slot.panel}
                mode={mode}
                slot={slot}
                dot={!slot.selected && unread[slot.panel] === true}
                count={badges[slot.panel] ?? 0}
                onSelect={onSelectPanel}
              />
            ))}
          </div>
        ) : null}
      </div>
      <Divider mode={mode} strength="section" />
      <div
        key={shown}
        role="tabpanel"
        aria-label={inspectorPanelLabel(shown)}
        className="cx-fade-in"
        style={{ flex: 1, minHeight: 0, overflowY: "auto" }}
      >
        {panels[shown] ?? null}
      </div>
    </section>
  );
}

export const Inspector = memo(InspectorView);
