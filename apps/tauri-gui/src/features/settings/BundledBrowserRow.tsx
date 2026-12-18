/** Web & browser › Reading pages: the browser Mokun reads pages with is its own, never the user's. */

import type { JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsRow } from "./settings-controls.js";
import { uiText } from "../../i18n/ui-text.js";

export function BundledBrowserRow({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <SettingsRow
      mode={mode}
      title={uiText("settings.schema.reading.bundledBrowser")}
      detail={uiText("settings.schema.reading.bundledBrowserDetail")}
    />
  );
}
