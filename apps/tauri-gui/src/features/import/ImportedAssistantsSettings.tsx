/**
 * Settings › Import data: the button that opens the import flow in a dialog,
 * then one row per past import with its undo and the progress of the
 * background pass that learns from imported chats.
 */

import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import type { ImportBatch, ImportStatus, ImportUndoKept } from "../../domain/import-preview.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsButton, SettingsNote, SettingsRow } from "../settings/settings-controls.js";
import type { ImportDeps, ImportManageDeps } from "./import-deps.js";
import { countsLabel, importAppName } from "./import-labels.js";
import { ImportFlow } from "./ImportFlow.js";

/**
 * How often the learning progress is read while a pass runs.
 * @provenance design — often enough to read as live, rare enough to cost the runtime nothing.
 */
const LEARNING_POLL_MS = 3000;

function batchTitle(batch: ImportBatch): string {
  const time = Date.parse(batch.createdAt);
  const date = Number.isNaN(time)
    ? ""
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(time);
  return uiText("importAssistants.settings.batch", { app: importAppName(batch.app), date });
}

/** One line for the chats that stayed and one for the projects; a kind without any has no line. */
export function keptLines(kept: ImportUndoKept): string[] {
  const list = new Intl.ListFormat(formatLocale, { type: "conjunction", style: "narrow" });
  const lines: string[] = [];
  if (kept.chats.length > 0) {
    const names = kept.chats.map(
      (chat) => chat.title ?? uiText("importAssistants.settings.untitledChat")
    );
    lines.push(uiText("importAssistants.settings.keptChats", { names: list.format(names) }));
  }
  if (kept.projects.length > 0) {
    const names = kept.projects.map(
      (project) => project.name ?? uiText("importAssistants.settings.unnamedProject")
    );
    lines.push(uiText("importAssistants.settings.keptProjects", { names: list.format(names) }));
  }
  return lines;
}

function useImportStatus(manage: ImportManageDeps): {
  status: ImportStatus | null;
  error: string | null;
  reload: () => void;
} {
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const learning = status?.learning !== undefined;
  useEffect(() => {
    let cancelled = false;
    const load = (): void => {
      void manage
        .status()
        .then((next) => {
          if (cancelled) return;
          setStatus(next);
          setError(null);
        })
        .catch(() => {
          if (!cancelled) setError(uiText("importAssistants.settings.loadFailed"));
        });
    };
    load();
    const timer = learning ? window.setInterval(load, LEARNING_POLL_MS) : undefined;
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [manage, revision, learning]);
  return { status, error, reload: useCallback(() => setRevision((n) => n + 1), []) };
}

export function ImportedAssistantsSettings({
  mode,
  deps,
  manage
}: {
  mode: ThemeMode;
  /** Null without a connection: the section only lists what exists. */
  deps: ImportDeps | null;
  manage: ImportManageDeps;
}): JSX.Element {
  const { status, error, reload } = useImportStatus(manage);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // The batch leaves the list, so this is the only place that names what stayed.
  const [kept, setKept] = useState<ImportUndoKept | null>(null);
  const confirm = useConfirmAlert(mode);
  const batches = status?.batches ?? [];

  const undo = (batch: ImportBatch): void => {
    setMessage(null);
    setFailure(null);
    setKept(null);
    void manage
      .undo(batch.batchId)
      .then((outcome) => {
        if (outcome.success) setMessage(uiText("importAssistants.settings.undone"));
        else setFailure(outcome.error ?? uiText("importAssistants.settings.undoFailed"));
        setKept(outcome.kept ?? null);
        reload();
      })
      .catch((cause: unknown) =>
        setFailure(unknownErrorMessage(cause, uiText("importAssistants.settings.undoFailed")))
      );
  };
  const ask = (batch: ImportBatch): void =>
    confirm.ask({
      actionId: "import.undo",
      title: uiText("importAssistants.settings.confirmTitle"),
      message: uiText("importAssistants.settings.confirmText", {
        items: countsLabel({ profile: false, ...batch.counts })
      }),
      confirmLabel: uiText("importAssistants.settings.undo"),
      onConfirm: () => undo(batch)
    });

  return (
    <>
      <SettingsPaneCard mode={mode} title={uiText("importAssistants.settings.import")}>
        <SettingsRow mode={mode} title={uiText("importAssistants.chooser.memories.sources")}>
          <SettingsButton
            mode={mode}
            variant="primary"
            disabled={deps === null}
            onClick={() => setOpen(true)}
          >
            {uiText("importAssistants.settings.start")}
          </SettingsButton>
        </SettingsRow>
        {message ? <SettingsNote mode={mode}>{message}</SettingsNote> : null}
        {error || failure ? <InlineError mode={mode}>{error ?? failure}</InlineError> : null}
        {kept
          ? keptLines(kept).map((line) => (
              <SettingsNote key={line} mode={mode}>
                {line}
              </SettingsNote>
            ))
          : null}
      </SettingsPaneCard>
      {batches.length > 0 ? (
        <SettingsPaneCard mode={mode} title={uiText("importAssistants.settings.title")}>
          {batches.map((batch) => (
            <SettingsRow
              key={batch.batchId}
              mode={mode}
              title={batchTitle(batch)}
              detail={countsLabel({ profile: false, ...batch.counts })}
            >
              <SettingsButton mode={mode} onClick={() => ask(batch)}>
                {uiText("importAssistants.settings.undo")}
              </SettingsButton>
            </SettingsRow>
          ))}
          {status?.learning ? (
            <SettingsNote mode={mode}>
              {uiText("importAssistants.settings.learning", {
                done: status.learning.done,
                total: status.learning.total
              })}
            </SettingsNote>
          ) : null}
        </SettingsPaneCard>
      ) : null}
      {confirm.element}
      {open && deps ? (
        <Dialog
          mode={mode}
          title={uiText("importAssistants.settings.import")}
          width={920}
          onClose={() => {
            setOpen(false);
            reload();
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 20,
              padding: 20,
              overflowY: "auto"
            }}
          >
            <ImportFlow
              mode={mode}
              deps={deps}
              onKept={(kept) => {
                reload();
                if (!kept.more) setOpen(false);
              }}
            />
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
