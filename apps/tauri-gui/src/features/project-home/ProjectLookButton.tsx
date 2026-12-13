/**
 * The project's badge as a button: the colour swatches and the icon grid open in a popover, so the grid
 * does not sit in the page (Swift `ProjectLookButton`).
 */

import { useRef, useState, type JSX } from "react";
import {
  DEFAULT_PROJECT_COLOR_ID,
  DEFAULT_PROJECT_ICON_ID
} from "../../domain/project-appearance.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { POPOVER_METRICS, PopoverPanel } from "../../ui/primitives/Popover.js";
import { iconSizes, paletteFor, tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { ProjectColorPicker, ProjectIconPicker } from "../projects/ProjectAppearancePickers.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";

/** The look popover's width. @provenance design (Swift `ProjectLookPopover.size`) */
const WIDTH = 360;

export function ProjectLookButton(props: {
  mode: ThemeMode;
  icon: string | undefined;
  color: string | undefined;
  onSelectIcon: (iconId: string) => void;
  onSelectColor: (colorId: string) => void;
}): JSX.Element {
  const { mode } = props;
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const icon = props.icon ?? DEFAULT_PROJECT_ICON_ID;
  const color = props.color ?? DEFAULT_PROJECT_COLOR_ID;
  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <button
        ref={anchor}
        type="button"
        className="cx-hover-row"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={uiText("projects.newProject.appearance")}
        title={uiText("projects.newProject.appearance")}
        onClick={() => setOpen((value) => !value)}
        style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: 2 }}
      >
        <ProjectBadge
          mode={mode}
          iconId={icon}
          colorId={color}
          size={tileSizes.md}
          glyphSize={iconSizes.control}
          emphasized
        />
        <span style={{ color: paletteFor(mode).inkMuted, display: "inline-flex" }}>
          <PhosphorGlyph id="caret-up-down" size={iconSizes.tiny} />
        </span>
      </button>
      {open ? (
        <PopoverPanel
          mode={mode}
          label={uiText("projects.newProject.appearance")}
          width={WIDTH}
          arrowX={32}
          anchorRef={anchor}
          onClose={() => setOpen(false)}
          style={{ top: `calc(100% + ${POPOVER_METRICS.arrowHeight}px)`, left: 0 }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 12,
              maxHeight: 380,
              overflowY: "auto"
            }}
          >
            <ProjectColorPicker mode={mode} selected={color} onSelect={props.onSelectColor} />
            <ProjectIconPicker
              mode={mode}
              selected={icon}
              colorId={color}
              onSelect={props.onSelectIcon}
            />
          </div>
        </PopoverPanel>
      ) : null}
    </span>
  );
}
