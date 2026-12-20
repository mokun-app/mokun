/**
 * General › "Encrypt keys on this computer": the answer to the one-time secret-store question,
 * changeable later. Rendered only where the machine has no system keyring (`store === null`);
 * when `MOKUN_SECRET_STORE` decided for the process the switch is read-only.
 */

import type { JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { SecretStoreActions } from "../providers/secret-store.js";
import { useSecretStoreStatus } from "../providers/use-secret-store-status.js";
import { SettingsNote, SettingsToggleRow } from "./settings-controls.js";

export function SecretStoreRow({
  mode,
  actions
}: {
  mode: ThemeMode;
  actions: SecretStoreActions;
}): JSX.Element | null {
  const { status, busy, error, choose } = useSecretStoreStatus(actions);
  if (!status || status.store !== null) return null;
  return (
    <>
      <SettingsToggleRow
        mode={mode}
        label={uiText("secretStore.settingLabel")}
        detail={status.envConsent ? uiText("secretStore.envDecides") : undefined}
        checked={status.envConsent || status.localKeyConsent === true}
        disabled={status.envConsent || busy}
        onChange={(next) => void choose(next)}
      />
      {error ? <SettingsNote mode={mode}>{error}</SettingsNote> : null}
    </>
  );
}
