/** The provider fields' label (Swift `SettingsField` label); the fields themselves are `TextField`s. */

import type { CSSProperties } from "react";
import { type ThemePalette, roleStyle } from "../../ui/theme/tokens.js";

export function providerFieldLabelStyle(palette: ThemePalette): CSSProperties {
  return { ...roleStyle("body", "semibold"), color: palette.inkSecondary };
}
