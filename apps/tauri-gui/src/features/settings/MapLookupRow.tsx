/**
 * Web & browser › Maps: whether place names may be sent to a geocoder and map
 * tiles fetched. The local mirror (`chat-appearance-prefs`) lets chat react at
 * once; the settings record carries it to the runtime.
 */

import { useEffect, type JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import {
  hydrateChatAppearancePrefs,
  patchChatAppearancePrefs
} from "../chat/chat-appearance-prefs.js";
import { useChatAppearancePrefs } from "../chat/use-chat-appearance-prefs.js";
import { SettingsToggleRow } from "./settings-controls.js";
import { uiText } from "../../i18n/ui-text.js";

export function MapLookupRow({
  mode,
  settings,
  onSave
}: {
  mode: ThemeMode;
  /** The pane's loaded record: the runtime's value seeds the local mirror. */
  settings: Record<string, unknown>;
  onSave: (patch: { mapLookupOnline: boolean }) => void;
}): JSX.Element {
  const { mapLookupOnline } = useChatAppearancePrefs();
  useEffect(() => {
    hydrateChatAppearancePrefs({ mapLookupOnline: settings.mapLookupOnline });
  }, [settings.mapLookupOnline]);
  return (
    <SettingsToggleRow
      mode={mode}
      label={uiText("settings.appearance.mapLookup")}
      detail={uiText("settings.appearance.mapLookupDetail")}
      checked={mapLookupOnline}
      onChange={(on) => {
        patchChatAppearancePrefs({ mapLookupOnline: on });
        onSave({ mapLookupOnline: on });
      }}
    />
  );
}
