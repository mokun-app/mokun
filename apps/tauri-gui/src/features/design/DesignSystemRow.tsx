/**
 * The page panel's design-system row: the current system's specimen, its name and "Change…",
 * which opens the picker (filter, import, every system) in a popover. Choosing there is choosing
 * anywhere (`DesignSystemChoices`).
 */

import { useState, type JSX } from "react";
import type { DesignCatalogPreviewLoader } from "../../app/use-design-catalog-previews.js";
import type { DesignSystemView } from "../../domain/design-catalog.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { PanelSection, PanelSectionHeader } from "../../ui/primitives/PanelList.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { ComposerPopoverAnchor } from "../chat/ComposerPopover.js";
import { DesignSystemChoices } from "./DesignSystemPicker.js";
import { DesignCatalogPicture } from "./DesignTemplateCard.js";

/**
 * Width of the specimen thumbnail.
 * @provenance design
 */
const THUMBNAIL_WIDTH = 72;

/**
 * Width of the picker's popover.
 * @provenance design
 */
const POPOVER_WIDTH = 360;

export interface DesignSystemRowProps {
  mode: ThemeMode;
  systems: DesignSystemView[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** The specimen pictures; absent keeps the neutral tile. */
  loader?: DesignCatalogPreviewLoader | undefined;
}

export function DesignSystemRow(props: DesignSystemRowProps): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const [open, setOpen] = useState(false);
  const current = props.systems.find((system) => system.id === props.selected) ?? null;
  const trigger = (
    <Button
      mode={mode}
      size="compact"
      variant="secondary"
      aria-expanded={open}
      data-popover-trigger=""
      onClick={() => setOpen(!open)}
    >
      {uiText("design.pagePanel.change")}
    </Button>
  );
  return (
    <PanelSection label={uiText("design.common.designSystem")}>
      <PanelSectionHeader mode={mode} title={uiText("design.common.designSystem")} />
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ width: THUMBNAIL_WIDTH, flexShrink: 0 }}>
          <DesignCatalogPicture
            mode={mode}
            loader={current ? props.loader : undefined}
            kind="system"
            id={current?.id ?? null}
            glyph="palette"
          />
        </span>
        <span
          style={{
            ...tierStyle(mode, "row"),
            flex: 1,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {current?.title ?? uiText("design.common.none")}
        </span>
        <ComposerPopoverAnchor
          mode={mode}
          open={open}
          onClose={() => setOpen(false)}
          label={uiText("design.common.designSystems")}
          role="dialog"
          side="top"
          align="end"
          width={POPOVER_WIDTH}
          trigger={trigger}
        >
          <div style={{ display: "grid", gap: 10 }}>
            <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
              {uiText("design.pagePanel.systemNote")}
            </span>
            <DesignSystemChoices
              mode={mode}
              systems={props.systems}
              selected={props.selected}
              onSelect={(id) => {
                props.onSelect(id);
                setOpen(false);
              }}
              importing={false}
              explainer={false}
            />
          </div>
        </ComposerPopoverAnchor>
      </div>
    </PanelSection>
  );
}
