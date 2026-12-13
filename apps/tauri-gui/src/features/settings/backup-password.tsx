/**
 * The password half of the backup card: protection on by default, a confirmed
 * password for the export, and a field for a protected archive's password that
 * appears once an import was refused for it. Passwords live in component state
 * only and are cleared once the file is written.
 */

import { useState, type JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { SettingsTextFieldRow, SettingsToggleRow } from "./settings-controls.js";

/**
 * Shortest password the runtime accepts; it counts bytes, this counts characters.
 * @provenance contract
 */
const MIN_PASSWORD_LENGTH = 8;

/** Runtime error codes that mean "ask for, or retype, the archive's password". */
export const PASSWORD_ERROR_CODES: ReadonlySet<string> = new Set([
  "password_required",
  "wrong_password"
]);

export interface BackupPasswordState {
  encrypt: boolean;
  setEncrypt: (on: boolean) => void;
  password: string;
  setPassword: (value: string) => void;
  repeat: string;
  setRepeat: (value: string) => void;
  /** Why the export cannot start yet; null when it is unprotected or confirmed. */
  problem: string | null;
  /** Null until an import was refused for its password. */
  importPassword: string | null;
  setImportPassword: (value: string | null) => void;
  clearExportPassword: () => void;
}

export function useBackupPassword(): BackupPasswordState {
  const [encrypt, setEncrypt] = useState(true);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [importPassword, setImportPassword] = useState<string | null>(null);
  const problem = !encrypt
    ? null
    : password.length < MIN_PASSWORD_LENGTH
      ? uiText("settings.backup.passwordShort")
      : password !== repeat
        ? uiText("settings.backup.passwordMismatch")
        : null;
  return {
    encrypt,
    setEncrypt,
    password,
    setPassword,
    repeat,
    setRepeat,
    problem,
    importPassword,
    setImportPassword,
    clearExportPassword: () => {
      setPassword("");
      setRepeat("");
    }
  };
}

/**
 * The rows as a list, not a component: the card lays out each element it is handed as one row,
 * so a wrapper component would fold the toggle and the password fields into one cell.
 */
export function backupPasswordRows({
  mode,
  state,
  disabled
}: {
  mode: ThemeMode;
  state: BackupPasswordState;
  disabled: boolean;
}): JSX.Element[] {
  const rows: JSX.Element[] = [
    <SettingsToggleRow
      key="encrypt"
      mode={mode}
      label={uiText("settings.backup.encrypt")}
      detail={
        state.encrypt
          ? uiText("settings.backup.encryptDetail")
          : uiText("settings.backup.plainDetail")
      }
      checked={state.encrypt}
      disabled={disabled}
      onChange={state.setEncrypt}
    />
  ];
  if (state.encrypt) {
    rows.push(
      <SettingsTextFieldRow
        key="password"
        mode={mode}
        type="password"
        autoComplete="new-password"
        label={uiText("settings.backup.password")}
        placeholder={uiText("settings.backup.password")}
        value={state.password}
        disabled={disabled}
        onChange={(event) => state.setPassword(event.target.value)}
      />,
      <SettingsTextFieldRow
        key="repeat"
        mode={mode}
        type="password"
        autoComplete="new-password"
        label={uiText("settings.backup.passwordRepeat")}
        placeholder={uiText("settings.backup.passwordRepeat")}
        detail={state.password.length > 0 ? state.problem : null}
        value={state.repeat}
        disabled={disabled}
        onChange={(event) => state.setRepeat(event.target.value)}
      />
    );
  }
  if (state.importPassword !== null) {
    rows.push(
      <SettingsTextFieldRow
        key="import"
        mode={mode}
        type="password"
        autoComplete="off"
        label={uiText("settings.backup.importPassword")}
        value={state.importPassword}
        disabled={disabled}
        onChange={(event) => state.setImportPassword(event.target.value)}
      />
    );
  }
  return rows;
}
