/**
 * "Have it built as an app": a small picker asks which code project builds the
 * design — a recent code folder or one chosen in the native dialog. Rust
 * resolves the choice and the runtime writes the hand-off INTO it
 * (`prepareDesignHandoff { id, target }` → `<target>/.mokun/design-handoff/`)
 * and words the prompt; the Code tab then opens on that folder with the
 * prompt waiting in its composer (`composerSeed` lives in the shell state, so
 * it outlives the code runtime's start). The user sends it there. The chat
 * project half ("In a chat project") is `use-design-hand-off-choice.tsx`.
 */

import { useCallback, useState, type Dispatch, type JSX, type SetStateAction } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import { persistSurface } from "../application/app-shell-store.js";
import {
  designHandoffTargets,
  type HandoffRecentWorkspace,
  type HandoffTargetRow
} from "../application/design-handoff-targets.js";
import { shellHandoffToCode } from "../application/design-shell.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { DesignHandoffPicker } from "../features/design/DesignHandoffPicker.js";
import type {
  DesignHandoffOutcome,
  DesignHandoffTarget
} from "../infrastructure/tauri/design-bridge.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { uiText } from "../i18n/ui-text.js";
import { useDesignHandOffChoice, type DesignHandoffChat } from "./use-design-hand-off-choice.js";

/** The native half (Tauri: recents listing, folder picker, grant-consuming hand-off). */
export interface DesignHandoffPort {
  list: () => Promise<{ recents: HandoffRecentWorkspace[]; homeDir: string }>;
  /** The native folder picker (new folders allowed); null when cancelled. */
  pickFolder: () => Promise<{ grantId: string; name: string } | null>;
  prepare: (
    connectionId: string,
    projectId: string,
    target: DesignHandoffTarget
  ) => Promise<DesignHandoffOutcome>;
}

/** The Code tab's open workspace and how to open another (App root). */
export interface DesignHandoffWorkspace {
  /** Lease of the code workspace the window has open, when it has one. */
  currentLeaseId?: string | undefined;
  open?: ((root: string, name: string, recentId?: string) => void) | undefined;
  /** Serves a chat project in the window without making it Code's folder. */
  openChat?: ((root: string, name: string) => void) | undefined;
  /** The chat half (chat projects, the runtime call, the Chat tab); absent = code only. */
  chat?: DesignHandoffChat | undefined;
}

interface PickerState {
  /** The design the picker is for. */
  designId: string;
  rows: HandoffTargetRow[] | null;
  busyName: string | null;
  error: string | null;
  /** The recents could not be listed: "none yet" would be untrue. */
  recentsFailed: boolean;
}

/** Refusals Rust makes before the runtime is asked arrive as a code; the client words them. */
function handoffFailureText(outcome: { error: string; code?: string | undefined }): string {
  if (outcome.error) return outcome.error;
  switch (outcome.code) {
    case "choose_code_folder":
      return uiText("design.handoff.codeChooseFolder");
    case "code_folder_missing":
      return uiText("design.handoff.codeFolderMissing");
    case "code_folder_reserved":
      return uiText("design.handoff.codeFolderReserved");
    default:
      return uiText("app.design.handoffFailed");
  }
}

export function useDesignHandoff(input: {
  theme: ThemeMode;
  /** The open design (the preview bar's entry); null where the caller names the design. */
  projectId: string | null;
  connectionId: string | null;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  /** Folders chat projects serve: never offered as code projects. */
  chatProjectRoots: ReadonlyArray<string | undefined>;
  port?: DesignHandoffPort | undefined;
  workspace?: DesignHandoffWorkspace | undefined;
}): {
  /** "In a chat project…" for the open design; null without one (or without a chat half). */
  toChat: (() => void) | null;
  /** "Have it built as an app…" for the open design; null without one (or without the native half). */
  toCode: (() => void) | null;
  /** The same for a named design (a sidebar row, an overview card). */
  toChatFor: ((designId: string) => void) | null;
  toCodeFor: ((designId: string) => void) | null;
  dialog: JSX.Element | null;
} {
  const { theme, projectId, connectionId, setShell, chatProjectRoots, port, workspace } = input;
  const [picker, setPicker] = useState<PickerState | null>(null);
  const currentLeaseId = workspace?.currentLeaseId;
  const openWorkspace = workspace?.open;

  const startCode = useCallback(
    (designId: string): void => {
      if (!port) return;
      setPicker({ designId, rows: null, busyName: null, error: null, recentsFailed: false });
      void port
        .list()
        .then(({ recents, homeDir }) => {
          const rows = designHandoffTargets(recents, { currentLeaseId, chatProjectRoots, homeDir });
          setPicker((prev) => (prev ? { ...prev, rows } : prev));
        })
        .catch((cause: unknown) =>
          setPicker((prev) =>
            prev
              ? {
                  ...prev,
                  rows: [],
                  recentsFailed: true,
                  error: uiText("design.handoff.recentsFailed", {
                    reason: unknownErrorMessage(cause)
                  })
                }
              : prev
          )
        );
    },
    [port, currentLeaseId, chatProjectRoots]
  );

  const designId = picker?.designId ?? null;
  const handOff = useCallback(
    async (target: DesignHandoffTarget, name: string): Promise<void> => {
      if (!port || !designId || !connectionId) return;
      setPicker((prev) => (prev ? { ...prev, busyName: name, error: null } : prev));
      const outcome = await port
        .prepare(connectionId, designId, target)
        .catch((cause: unknown): DesignHandoffOutcome => ({
          success: false,
          error: unknownErrorMessage(cause)
        }));
      if (!outcome.success) {
        const error = handoffFailureText(outcome);
        setPicker((prev) => (prev ? { ...prev, busyName: null, error } : prev));
        return;
      }
      setPicker(null);
      persistSurface("code");
      setShell((prev) => shellHandoffToCode(prev, outcome.prompt));
      // The folder already open needs no other workspace (one runtime start).
      const { recentId, root, name: folderName } = outcome.workspace;
      if (recentId !== currentLeaseId) openWorkspace?.(root, folderName, recentId);
    },
    [port, designId, connectionId, setShell, currentLeaseId, openWorkspace]
  );

  const chooseFolder = useCallback((): void => {
    if (!port) return;
    void port
      .pickFolder()
      .then((picked) => (picked ? handOff({ grantId: picked.grantId }, picked.name) : undefined))
      .catch((cause: unknown) =>
        setPicker((prev) =>
          prev ? { ...prev, busyName: null, error: unknownErrorMessage(cause) } : prev
        )
      );
  }, [port, handOff]);

  const choice = useDesignHandOffChoice({ theme, chat: workspace?.chat });

  const pickerDialog = picker ? (
    <DesignHandoffPicker
      mode={theme}
      rows={picker.rows}
      busyName={picker.busyName}
      error={picker.error}
      recentsFailed={picker.recentsFailed}
      onChoose={(row) => void handOff({ recentId: row.recentId }, row.name)}
      onChooseFolder={chooseFolder}
      onCancel={() => setPicker(null)}
    />
  ) : null;

  const ready = connectionId !== null;
  const toChatFor = ready ? choice.open : null;
  const toCodeFor = ready && port ? startCode : null;
  return {
    toChat: projectId && toChatFor ? () => toChatFor(projectId) : null,
    toCode: projectId && toCodeFor ? () => toCodeFor(projectId) : null,
    toChatFor,
    toCodeFor,
    dialog:
      choice.dialog || pickerDialog ? (
        <>
          {choice.dialog}
          {pickerDialog}
        </>
      ) : null
  };
}
