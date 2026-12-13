/**
 * The inspector as a 48 pt rail: the same slot buttons as the header, stacked, shown where the
 * layout has no room for the column (beside a companion, a narrow window). A slot opens its panel
 * as the compact popover anchored to the rail; the shell hosts it.
 */

import { memo, type JSX, type RefObject } from "react";
import { inspectorSlots, type InspectorPanel } from "../../application/inspector-slots.js";
import { uiText } from "../../i18n/ui-text.js";
import { InspectorSlotButton } from "./InspectorSlotButton.js";
import { NO_AVAILABILITY, type InspectorProps } from "./Inspector.js";

export interface InspectorRailProps extends Pick<
  InspectorProps,
  "mode" | "surface" | "availability" | "activePanel" | "unread" | "badges"
> {
  /** The popover is open: the slot it shows is marked selected. */
  open: boolean;
  onSelectPanel: (panel: InspectorPanel) => void;
  railRef?: RefObject<HTMLDivElement | null>;
}

function InspectorRailView({
  mode,
  surface = "code",
  availability = NO_AVAILABILITY,
  activePanel,
  unread = {},
  badges = {},
  open,
  onSelectPanel,
  railRef
}: InspectorRailProps): JSX.Element {
  const slots = inspectorSlots(availability, surface, activePanel);
  return (
    <div
      ref={railRef}
      role="tablist"
      aria-orientation="vertical"
      aria-label={uiText("inspector.panelsLabel")}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 2,
        paddingTop: 12
      }}
    >
      {slots.map((slot) => {
        const selected = open && slot.selected;
        return (
          <InspectorSlotButton
            key={slot.panel}
            mode={mode}
            slot={{ ...slot, selected }}
            dot={!selected && unread[slot.panel] === true}
            count={badges[slot.panel] ?? 0}
            onSelect={onSelectPanel}
          />
        );
      })}
    </div>
  );
}

export const InspectorRail = memo(InspectorRailView);
