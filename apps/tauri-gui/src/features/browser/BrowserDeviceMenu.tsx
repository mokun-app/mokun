/**
 * The header's device menu: the page at the pane's own size, or as a phone, a
 * tablet or a desktop. It names what the agent or the user chose.
 */

import { useRef, useState, type JSX } from "react";
import type { BrowserDeviceAction } from "./browser-pane-port.js";
import { describeBrowserEmulation, type BrowserEmulationView } from "../../domain/browser-pane.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function BrowserDeviceMenu({
  mode,
  emulation,
  onShowAs
}: {
  mode: ThemeMode;
  emulation: BrowserEmulationView | null;
  onShowAs: (action: BrowserDeviceAction) => void;
}): JSX.Element {
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const item = (action: BrowserDeviceAction, label: string, icon: string, shown: boolean) => ({
    kind: "item" as const,
    id: action,
    label,
    icon: shown ? "check" : icon,
    onSelect: () => onShowAs(action)
  });
  const shown = emulation?.device;
  const entries: MenuEntry[] = [
    ...(emulation
      ? [
          {
            kind: "header" as const,
            id: "device-state",
            label: describeBrowserEmulation(emulation)
          }
        ]
      : []),
    item("resetEmulation", uiText("design.menus.device.fit"), "grid-corners", !emulation),
    item("showPhone", uiText("design.menus.device.phone"), "device-mobile", shown === "mobile"),
    item("showTablet", uiText("design.menus.device.tablet"), "device-tablet", shown === "tablet"),
    item("showDesktop", uiText("design.menus.device.desktop"), "desktop", false)
  ];
  return (
    <>
      <span ref={anchorRef} style={{ display: "inline-flex" }}>
        <ToolbarButton
          mode={mode}
          label={uiText("browser.pane.device")}
          glyph={shown === "tablet" ? "device-tablet" : "device-mobile"}
          pressed={emulation !== null}
          aria-haspopup="menu"
          aria-expanded={at !== null}
          onClick={() => {
            const rect = anchorRef.current?.getBoundingClientRect();
            setAt(at ? null : { x: rect?.left ?? 0, y: (rect?.bottom ?? 0) + 4 });
          }}
        />
      </span>
      {at ? (
        <ContextMenu
          mode={mode}
          label={uiText("browser.pane.device")}
          x={at.x}
          y={at.y}
          entries={entries}
          anchorRef={anchorRef}
          onClose={() => setAt(null)}
        />
      ) : null}
    </>
  );
}
