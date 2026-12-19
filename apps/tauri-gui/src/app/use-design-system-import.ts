/**
 * Importing a design system into the runtime's library (out of
 * `use-design-create.ts`): pick, import, reload the pack, and tell what the
 * source could not carry over. The runtime words the notes; they show beside
 * the system on the overview, or as the open design's line when one is open.
 */

import { useCallback, useState } from "react";
import type {
  DesignImportNotes,
  DesignSystemImportOutcome
} from "../domain/design-import-notes.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import type { DesignSystemImportPort } from "./use-design-tab.js";
import { uiText } from "../i18n/ui-text.js";

export function useDesignSystemImport(input: {
  designSystemImport: DesignSystemImportPort | undefined;
  connectionId: string | null;
  reloadPack: () => Promise<void>;
  /** The tab's error line, which also carries a design's notes. */
  setError: (message: string | null) => void;
  /** Whether a design is open now (the notes go to its line, not the overview). */
  projectOpen: () => boolean;
}): {
  importing: boolean;
  /** The new system's id, null when the pick was cancelled or the import refused. */
  importDesignSystem: (directory: boolean) => Promise<string | null>;
  importNotes: DesignImportNotes | null;
  dismissImportNotes: () => void;
} {
  const { designSystemImport, connectionId, reloadPack, setError, projectOpen } = input;
  const [importing, setImporting] = useState(false);
  const [importNotes, setImportNotes] = useState<DesignImportNotes | null>(null);

  const importDesignSystem = useCallback(
    async (directory: boolean): Promise<string | null> => {
      if (!designSystemImport || !connectionId) return null;
      const picked = await designSystemImport.pick(directory);
      if (!picked) return null;
      setImporting(true);
      setError(null);
      setImportNotes(null);
      try {
        const result = await designSystemImport
          .run(connectionId, picked)
          .catch((cause: unknown): DesignSystemImportOutcome => ({
            success: false,
            error: unknownErrorMessage(cause)
          }));
        if (!result.success || !result.systemId) {
          setError(
            result.error
              ? uiText("app.design.notImportedReason", { name: picked.name, reason: result.error })
              : uiText("app.design.notImported", { name: picked.name })
          );
          return null;
        }
        await reloadPack();
        const warnings = result.warnings ?? [];
        if (warnings.length > 0) {
          const title = result.title ?? picked.name;
          if (projectOpen()) {
            setError(
              uiText("design.importNotes.line", {
                name: title,
                notes: warnings.map((warning) => warning.text).join(" ")
              })
            );
          } else {
            setImportNotes({ systemId: result.systemId, title, warnings });
          }
        }
        return result.systemId;
      } finally {
        setImporting(false);
      }
    },
    [designSystemImport, connectionId, reloadPack, setError, projectOpen]
  );

  const dismissImportNotes = useCallback((): void => setImportNotes(null), []);
  return { importing, importDesignSystem, importNotes, dismissImportNotes };
}
