/**
 * Fields and sections a pane renders outside its own schema pane, so every
 * host draws the same rows: Terse answers inside Personalization's answer
 * style, and the app-wide on-device search models above every Memory & search
 * tab.
 */

import { opts } from "./schema-options.js";
import type { SettingsCategorySchema, SettingsField } from "./settings-schema.js";
import { uiText } from "../../i18n/ui-text.js";

export const TERSE_ANSWERS_FIELD: SettingsField = {
  key: "cavemanLevel",
  label: uiText("settings.schema.saveTokens.terse"),
  info: {
    title: uiText("settings.schema.saveTokens.terseInfo"),
    sections: [
      {
        title: uiText("settings.schema.saveTokens.lite"),
        body: uiText("settings.schema.saveTokens.liteBody")
      },
      {
        title: uiText("settings.schema.saveTokens.full"),
        body: uiText("settings.schema.saveTokens.fullBody")
      },
      {
        title: uiText("settings.schema.saveTokens.ultra"),
        body: uiText("settings.schema.saveTokens.ultraBody")
      }
    ]
  },
  control: {
    kind: "segmented",
    options: opts(
      ["off", uiText("settings.common.off")],
      ["lite", uiText("settings.schema.saveTokens.lite")],
      ["full", uiText("settings.schema.saveTokens.full")],
      ["ultra", uiText("settings.schema.saveTokens.ultra")]
    )
  }
};

export const ON_DEVICE_MODELS_SCHEMA: SettingsCategorySchema = {
  id: "onDeviceModels",
  cards: [
    {
      id: "on-device-models",
      title: uiText("settings.schema.onDevice.title"),
      subtitle: uiText("settings.schema.onDevice.subtitle"),
      items: [
        {
          key: "semanticMemoryEnabled",
          label: uiText("settings.schema.onDevice.semantic"),
          control: {
            kind: "toggleCard",
            detail: uiText("settings.schema.onDevice.semanticDetail")
          }
        }
      ]
    }
  ]
};
