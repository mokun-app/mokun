/**
 * The app-wide on-device search models card that opens Memory & search: the
 * setting applies to every project, so no tab or loading state hides it.
 */

import type { JSX } from "react";
import { SHELL_MODAL_METRICS } from "../application/derived/shell-modal-metrics.js";
import {
  GenericSettingsSection,
  type GenericSettingsActions
} from "../features/settings/GenericSettingsSection.js";
import { SETTINGS_PAGE_MAX_WIDTH } from "../features/settings/settings-metrics.js";
import { ON_DEVICE_MODELS_SCHEMA } from "../features/settings/settings-shared-fields.js";
import type { ThemeMode } from "../ui/theme/tokens.js";

export function OnDeviceModelsSection({
  mode,
  actions
}: {
  mode: ThemeMode;
  actions: GenericSettingsActions;
}): JSX.Element {
  return (
    <div
      style={{
        flexShrink: 0,
        width: "100%",
        maxWidth: SETTINGS_PAGE_MAX_WIDTH + 2 * SHELL_MODAL_METRICS.contentInset,
        boxSizing: "border-box",
        padding: `4px ${SHELL_MODAL_METRICS.contentInset}px 12px`
      }}
    >
      <GenericSettingsSection mode={mode} category={ON_DEVICE_MODELS_SCHEMA} actions={actions} />
    </div>
  );
}
