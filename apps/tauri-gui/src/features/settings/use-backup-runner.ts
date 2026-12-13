/**
 * One backup action at a time: the busy text while it runs, then its note or
 * its error. A refusal for the archive's password is not an error to show raw:
 * it opens the import-password field and says what to do.
 */

import { useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { BackupOutcome } from "./BackupSettings.js";
import { PASSWORD_ERROR_CODES, type BackupPasswordState } from "./backup-password.js";

export interface BackupRunner {
  busy: string | null;
  message: string | null;
  error: string | null;
  /** Resolves true when the action succeeded. */
  run: (
    busyText: string,
    work: () => Promise<BackupOutcome>,
    note: string | ((result: BackupOutcome) => string),
    failed: string
  ) => Promise<boolean>;
}

export function useBackupRunner(pw: BackupPasswordState): BackupRunner {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (
    busyText: string,
    work: () => Promise<BackupOutcome>,
    note: string | ((result: BackupOutcome) => string),
    failed: string
  ): Promise<boolean> => {
    setBusy(busyText);
    setError(null);
    setMessage(null);
    try {
      const result = await work();
      if (result.cancelled) return false;
      if (!result.success) {
        if (result.errorCode !== undefined && PASSWORD_ERROR_CODES.has(result.errorCode)) {
          pw.setImportPassword(pw.importPassword ?? "");
          throw new Error(
            result.errorCode === "wrong_password"
              ? uiText("settings.backup.importPasswordWrong")
              : uiText("settings.backup.importPasswordNeeded")
          );
        }
        throw new Error(result.error ?? failed);
      }
      pw.setImportPassword(null);
      setMessage(typeof note === "function" ? note(result) : note);
      return true;
    } catch (err) {
      setError(unknownErrorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, message, error, run };
}
