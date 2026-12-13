/**
 * Floating Code/Chat/Design selector matching Swift `MokunModeSwitcher`.
 * Design is a client tab over the chat runtime (`application/design-shell.ts`).
 * This is shell chrome, not a generic settings choice group: its compact
 * capsule geometry and neutral selected state are intentionally distinct
 * (look shared with the companion switch: `mode-rail.ts`).
 */

import type { JSX } from "react";
import type { ClientSurface } from "../../application/design-shell.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  type ThemeMode,
  controlSizes,
  radii,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { useRadioRoving } from "../design/use-radio-roving.js";
import { modeRailSegmentStyle, modeRailStyle } from "./mode-rail.js";

export interface SurfaceModeSwitcherProps {
  mode: ThemeMode;
  selected: ClientSurface;
  onSelect: (mode: ClientSurface) => void;
  /** Labels hidden (the name stays in the tooltip and accessible name): a narrow titlebar. */
  iconOnly?: boolean;
}

const OPTIONS: ReadonlyArray<{
  id: ClientSurface;
  label: string;
  icon: "code" | "chats" | "palette";
  iconWidth: number;
  title: string;
}> = [
  {
    id: "code",
    label: uiText("welcome.spaces.code.label"),
    icon: "code",
    iconWidth: 18,
    title: uiText("shell.surface.codeHelp")
  },
  {
    id: "chat",
    label: uiText("welcome.spaces.chat.label"),
    icon: "chats",
    iconWidth: 22,
    title: uiText("shell.surface.chatHelp")
  },
  {
    id: "design",
    label: uiText("welcome.spaces.design.label"),
    icon: "palette",
    iconWidth: 14,
    title: uiText("shell.surface.designHelp")
  }
];

export function SurfaceModeSwitcher({
  mode,
  selected,
  onSelect,
  iconOnly = false
}: SurfaceModeSwitcherProps): JSX.Element {
  const roving = useRadioRoving<HTMLDivElement>(true);
  return (
    <div
      ref={roving.ref}
      onKeyDown={roving.onKeyDown}
      role="radiogroup"
      aria-label={uiText("shell.surface.label")}
      style={{
        display: "flex",
        gap: 4,
        padding: 4,
        borderRadius: radii.pill,
        ...modeRailStyle(mode)
      }}
    >
      {OPTIONS.map((option) => {
        const active = option.id === selected;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={iconOnly ? option.label : undefined}
            title={option.title}
            onClick={() => onSelect(option.id)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6, // Titlebar control: 28 + 2 × 4 inset leaves air inside the 42 px title row.
              height: controlSizes.compactIcon,
              padding: iconOnly ? "0 8px" : "0 12px",
              borderRadius: radii.pill,
              border: 0,
              ...modeRailSegmentStyle(mode, active),
              ...sizeStyle("caption", "semibold"),
              lineHeight: 1,
              whiteSpace: "nowrap"
            }}
          >
            <span
              aria-hidden="true"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: iconOnly ? undefined : option.iconWidth,
                height: 11
              }}
            >
              <PhosphorGlyph id={option.icon} size={iconSizes.caption} />
            </span>
            {iconOnly ? null : option.label}
          </button>
        );
      })}
    </div>
  );
}
