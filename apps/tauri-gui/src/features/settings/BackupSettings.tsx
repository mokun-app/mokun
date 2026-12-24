/**
 * Local backup: a zip of this machine's Mokun data folder, exported through the
 * native save dialog and imported from a native picker grant (merge or
 * replace). `actions` is null where no desktop bridge exists (browser preview).
 * Reference: Swift Backup settings (`localBackupSection`).
 */

import { useState, type JSX, type ReactNode } from "react";
import { iconSizes, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  SettingsButton,
  SettingsDangerZone,
  SettingsNote,
  SettingsRow,
  SettingsToggleRow
} from "./settings-controls.js";
import { backupPasswordRows, useBackupPassword } from "./backup-password.js";
import { useBackupRunner } from "./use-backup-runner.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import {
  RestoredFolderGrantsSection,
  useRestoredGrants,
  type RestoredGrantsPort
} from "./RestoredFolderGrantsSection.js";
import type { RestoredFolderGrant } from "../../domain/restored-grants.js";

export interface BackupOutcome {
  success: boolean;
  cancelled?: boolean;
  error?: string;
  /** The runtime's reason when it is about the password (`password_required`, `wrong_password`). */
  errorCode?: string;
  /** Workplan files written into project folders by a restore. */
  projectStateFiles?: number;
  /** Project folders the archive named that this computer did not know; their plans wait. */
  skippedProjectRoots?: string[];
  /** Folder access a restore left off until the user allows it. */
  pendingFolderGrants?: RestoredFolderGrant[];
}

/** The import note; a restore that kept plans for unknown folders says they wait. */
export function importNote(base: string): (result: BackupOutcome) => string {
  return (result) =>
    result.skippedProjectRoots !== undefined && result.skippedProjectRoots.length > 0
      ? `${base}. ${uiText("settings.backup.plansWaiting")}`
      : base;
}

export interface BackupActions {
  exportBackup: (options: {
    includeLogs: boolean;
    includeTraces: boolean;
    includeLsp: boolean;
    /** Present when the archive is to be encrypted. */
    password?: string;
  }) => Promise<BackupOutcome>;
  importBackup: (mode: "merge" | "replace", password?: string) => Promise<BackupOutcome>;
}

export interface BackupSettingsProps {
  mode: ThemeMode;
  actions: BackupActions | null;
  /** Names this machine in the subtitle ("this PC"). */
  device: string;
  /** Cards that sit between the local backup and its danger zone (the zone closes the pane). */
  after?: ReactNode;
  /** Folder access waiting after a restore; absent without a runtime to ask. */
  restored?: { port: RestoredGrantsPort | null; homeDir: string };
}

function replaceRequest(onConfirm: () => void): ConfirmRequest {
  return {
    actionId: "backup.replace",
    title: uiText("settings.backup.replaceConfirmTitle"),
    message: uiText("settings.backup.replaceConfirmMessage"),
    confirmLabel: uiText("settings.backup.replaceConfirmButton"),
    onConfirm
  };
}

/** The pane's destructive import, asked before it runs. */
function ReplaceZone({
  mode,
  disabled,
  onReplace
}: {
  mode: ThemeMode;
  disabled: boolean;
  onReplace: () => void;
}): JSX.Element {
  const confirm = useConfirmAlert(mode);
  return (
    <>
      <SettingsDangerZone mode={mode}>
        <SettingsRow
          mode={mode}
          title={uiText("settings.backup.replaceTitle")}
          detail={uiText("settings.backup.replaceDetail")}
        >
          <SettingsButton
            mode={mode}
            variant="danger"
            disabled={disabled}
            title={uiText("settings.backup.replaceHint")}
            aria-label={uiText("settings.backup.replaceLabel")}
            onClick={() => confirm.ask(replaceRequest(onReplace))}
          >
            {uiText("settings.backup.importReplace")}
          </SettingsButton>
        </SettingsRow>
      </SettingsDangerZone>
      {confirm.element}
    </>
  );
}
export function BackupSettings({
  mode,
  actions,
  device,
  after,
  restored
}: BackupSettingsProps): JSX.Element {
  const palette = paletteFor(mode);
  const [includeLogs, setIncludeLogs] = useState(false);
  const [includeTraces, setIncludeTraces] = useState(false);
  const [includeLsp, setIncludeLsp] = useState(false);
  const pw = useBackupPassword();
  const { busy, message, error, run } = useBackupRunner(pw);
  const grants = useRestoredGrants(restored?.port ?? null);

  const disabled = busy !== null || actions === null;
  const exportBlocked = pw.encrypt && pw.problem !== null;
  const importWith = async (mode: "merge" | "replace"): Promise<BackupOutcome> => {
    const result = await actions!.importBackup(
      mode,
      pw.importPassword ? pw.importPassword : undefined
    );
    if (result.success && result.pendingFolderGrants) grants.show(result.pendingFolderGrants);
    return result;
  };

  const onReplace = (): void =>
    void run(
      uiText("settings.backup.replacing"),
      () => importWith("replace"),
      importNote(uiText("settings.backup.replaced")),
      uiText("settings.backup.replaceFailed")
    );

  return (
    <>
      <RestoredFolderGrantsSection
        mode={mode}
        model={grants}
        device={device}
        homeDir={restored?.homeDir ?? ""}
      />
      <SettingsPaneCard
        mode={mode}
        title={uiText("settings.backup.title")}
        subtitle={uiText("settings.backup.subtitle", { device })}
      >
        <SettingsToggleRow
          mode={mode}
          label={uiText("settings.backup.includeLogs")}
          checked={includeLogs}
          disabled={actions === null}
          onChange={setIncludeLogs}
        />
        <SettingsToggleRow
          mode={mode}
          label={uiText("settings.backup.includeTraces")}
          checked={includeTraces}
          disabled={actions === null}
          onChange={setIncludeTraces}
        />
        <SettingsToggleRow
          mode={mode}
          label={uiText("settings.backup.includeLsp")}
          checked={includeLsp}
          disabled={actions === null}
          onChange={setIncludeLsp}
        />
        {backupPasswordRows({ mode, state: pw, disabled: actions === null })}
        <SettingsRow
          mode={mode}
          title={uiText("settings.backup.row")}
          detail={
            actions === null
              ? uiText("settings.backup.unavailable")
              : uiText("settings.backup.scopeNote")
          }
        >
          <SettingsButton
            mode={mode}
            disabled={disabled || exportBlocked}
            onClick={() => {
              if (!actions) return;
              void run(
                uiText("settings.backup.exporting"),
                () =>
                  actions.exportBackup({
                    includeLogs,
                    includeTraces,
                    includeLsp,
                    ...(pw.encrypt ? { password: pw.password } : {})
                  }),
                uiText("settings.backup.saved"),
                uiText("settings.backup.exportFailed")
              ).then((saved) => {
                // The password is not kept around once the file is written.
                if (saved) pw.clearExportPassword();
              });
            }}
          >
            {uiText("settings.backup.export")}
          </SettingsButton>
          <SettingsButton
            mode={mode}
            disabled={disabled}
            onClick={() => {
              if (!actions) return;
              void run(
                uiText("settings.backup.merging"),
                () => importWith("merge"),
                importNote(uiText("settings.backup.merged")),
                uiText("settings.backup.mergeFailed")
              );
            }}
          >
            {uiText("settings.backup.importMerge")}
          </SettingsButton>
        </SettingsRow>
        {busy !== null ? <SettingsNote mode={mode}>{busy}</SettingsNote> : null}
        {message !== null ? (
          <SettingsNote mode={mode}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ color: palette.success, display: "inline-flex" }}>
                <PhosphorGlyph id="check-circle" size={iconSizes.inline} />
              </span>
              {message}
            </span>
          </SettingsNote>
        ) : null}
        {error !== null ? (
          <InlineError mode={mode} size="body">
            {error}
          </InlineError>
        ) : null}
      </SettingsPaneCard>
      {after}
      <ReplaceZone mode={mode} disabled={disabled} onReplace={onReplace} />
    </>
  );
}
