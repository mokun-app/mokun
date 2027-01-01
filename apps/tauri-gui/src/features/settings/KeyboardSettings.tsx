/**
 * Keyboard shortcuts pane — Swift `SettingsKeyboardPane` over the shared
 * `contracts/shortcuts.json` catalog, drawn with the `HotKeyRecorderButton` chip chrome.
 * Remapping is not wired in the desktop shell, so chips are read-only and
 * labels follow the platform modifier vocabulary.
 */

import type { JSX } from "react";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { SettingsNote } from "./settings-controls.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { uiText } from "../../i18n/ui-text.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { APP_SHORTCUTS, shortcutLabel } from "../../application/app-menu-model.js";

export interface KeyboardSettingsProps {
  mode: ThemeMode;
  /** The OS the shell reports, so labels follow its modifier vocabulary (Windows redo is Ctrl+Y). */
  platform: DesktopPlatform;
}

/** The shortcut list: one row per `contracts/shortcuts.json` entry, in the Mac pane's order. */
const ROW_IDS = [
  "settings",
  "newChat",
  "newIncognitoChat",
  "openFolder",
  "searchEverything",
  "focusComposer",
  "chooseModel",
  "findInChats",
  "findInThread",
  "stopGeneration",
  "toggleTerminal",
  "toggleChanges",
  "toggleSidebar",
  "toggleInspector",
  "goToChat",
  "showCode",
  "showChat",
  "showDesign",
  "quickOpen",
  "increaseTextSize",
  "decreaseTextSize",
  "resetTextSize",
  "designFit"
] as const satisfies ReadonlyArray<keyof typeof APP_SHORTCUTS>;

export type KeyboardShortcutId = (typeof ROW_IDS)[number];

export interface ShortcutRow {
  id: KeyboardShortcutId;
  title: string;
}

export const KEYBOARD_SHORTCUT_DEFAULTS: readonly ShortcutRow[] = ROW_IDS.map((id) => ({
  id,
  title: uiText(`nav.shortcuts.actions.${id}`)
}));

export function KeyboardSettings({ mode, platform }: KeyboardSettingsProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <SettingsPaneCard mode={mode} title={uiText("nav.shortcuts.title")}>
      {KEYBOARD_SHORTCUT_DEFAULTS.map((row) => (
        <SettingsRow key={row.id} mode={mode} title={row.title}>
          <kbd
            aria-label={uiText("nav.shortcuts.rowLabel", { action: row.title })}
            title={uiText("nav.shortcuts.remapUnavailable")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              height: 32,
              boxSizing: "border-box",
              padding: "0 10px",
              borderRadius: radii.row,
              background: withAlpha(palette.panelMuted, 0.9),
              border: `1px solid ${withAlpha(palette.borderSoft, 0.88)}`,
              fontFamily: fontStacks.chrome
            }}
          >
            <span style={{ color: palette.accent, display: "inline-flex" }}>
              <PhosphorGlyph id="keyboard" size={iconSizes.inline} />
            </span>
            <span
              style={{ minWidth: 88, ...sizeStyle("bodySmall", "semibold"), color: palette.ink }}
            >
              {shortcutLabel(APP_SHORTCUTS[row.id], platform)}
            </span>
          </kbd>
        </SettingsRow>
      ))}
      <SettingsNote mode={mode}>{uiText("nav.shortcuts.reserved")}</SettingsNote>
    </SettingsPaneCard>
  );
}
