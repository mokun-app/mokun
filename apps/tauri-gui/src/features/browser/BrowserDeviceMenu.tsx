/**
 * The header's device menu: present while the agent shows the page as another
 * device or color scheme. It names what is emulated and gives the pane its own
 * size back (`resetEmulation`).
 */

import { useRef, useState, type JSX } from "react";
import { describeBrowserEmulation, type BrowserEmulationView } from "../../domain/browser-pane.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function BrowserDeviceMenu({
  mode,
  emulation,
  onReset
}: {
  mode: ThemeMode;
  emulation: BrowserEmulationView;
  onReset: () => void;
}): JSX.Element {
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const entries: MenuEntry[] = [
    { kind: "header", id: "device-state", label: describeBrowserEmulation(emulation) },
    {
      kind: "item",
      id: "device-reset",
      label: uiText("browser.pane.emulationReset"),
      icon: "arrow-counter-clockwise",
      onSelect: onReset
    }
  ];
  return (
    <>
      <span ref={anchorRef} style={{ display: "inline-flex" }}>
        <ToolbarButton
          mode={mode}
          label={uiText("browser.pane.device")}
          glyph={emulation.device === "tablet" ? "device-tablet" : "device-mobile"}
          pressed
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
