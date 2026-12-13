/**
 * The pre-add confirmation as a promise: `confirm(...)` resolves true when the
 * user adds the folder and false when they cancel. The runtime's plan loads
 * while the dialog is already open and never blocks adding (fail open). One
 * dialog at a time; asking again cancels the one still open.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { loadFolderIndexPlan, type FolderIndexPlanState } from "../domain/folder-index-plan.js";
import { FolderIndexPlanDialog } from "../features/chat/FolderIndexPlanDialog.js";
import { getFolderIndexPlanFromGrant } from "../infrastructure/tauri/desktop-bridge.js";
import type { ThemeMode } from "../ui/theme/tokens.js";

export type FolderIndexGrantPurpose = "projectReadOnlyPath" | "workingFolder";

export interface FolderIndexConfirmRequest {
  grantId: string;
  purpose: FolderIndexGrantPurpose;
  /** The folder's name as the dialog titles it. */
  name: string;
}

/** True = add and index the folder, false = cancelled. */
export type ConfirmFolderIndex = (request: FolderIndexConfirmRequest) => Promise<boolean>;

interface Pending {
  id: number;
  name: string;
  state: FolderIndexPlanState;
}

export function useFolderIndexConfirm(
  connectionId: string | null | undefined,
  mode: ThemeMode
): { confirm: ConfirmFolderIndex; dialog: ReactNode } {
  const [pending, setPending] = useState<Pending | null>(null);
  const settleRef = useRef<((confirmed: boolean) => void) | null>(null);
  const counterRef = useRef(0);

  const settle = useCallback((confirmed: boolean) => {
    const resolve = settleRef.current;
    settleRef.current = null;
    setPending(null);
    resolve?.(confirmed);
  }, []);

  // A dialog still open when the app root goes away is a cancel.
  useEffect(() => () => settleRef.current?.(false), []);

  const confirm = useCallback<ConfirmFolderIndex>(
    (request) =>
      new Promise<boolean>((resolve) => {
        settleRef.current?.(false);
        settleRef.current = resolve;
        const id = (counterRef.current += 1);
        setPending({ id, name: request.name, state: { phase: "loading" } });
        const plan = connectionId
          ? loadFolderIndexPlan(() =>
              getFolderIndexPlanFromGrant(connectionId, request.grantId, request.purpose)
            )
          : Promise.resolve(null);
        void plan.then((loaded) => {
          setPending((current) =>
            current && current.id === id
              ? {
                  ...current,
                  state: loaded ? { phase: "ready", plan: loaded } : { phase: "unavailable" }
                }
              : current
          );
        });
      }),
    [connectionId]
  );

  const dialog = pending ? (
    <FolderIndexPlanDialog
      mode={mode}
      folderName={pending.name}
      state={pending.state}
      onAnswer={settle}
    />
  ) : null;
  return { confirm, dialog };
}
