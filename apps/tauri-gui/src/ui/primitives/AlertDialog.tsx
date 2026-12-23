/**
 * Compact confirmation alert — the Swift `.alert(...)` / `NSAlert` shape used
 * for "Delete Conversation?" and About: app icon, bold centred title, short
 * message, side-by-side buttons (Windows: left-aligned text, no icon, the
 * affirmative button left of Cancel). Cancel takes initial focus (destructive
 * actions are never the Enter default); Escape and the scrim cancel. The
 * surface (scrim, card, focus trap) is the shared `ModalSurface`.
 */

import { useState, type JSX, type ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import {
  accentSurface,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  layers,
  sizeStyle,
  roleStyle,
  weights
} from "../theme/tokens.js";
import { buttonSpec } from "../theme/button-spec.js";
import { useUiPlatform } from "../ui-platform.js";
import { ModalSurface } from "./Dialog.js";
import type { ConfirmedActionId } from "./destructive-actions.js";

interface AlertActionBase {
  label: string;
  /** In-flight mutation: the button stays visible but inert. */
  disabled?: boolean;
  onSelect: () => void;
}

/**
 * A destructive button names the action it confirms (`contracts/destructive-
 * actions.json`), so a destructive alert without a contract row does not
 * type-check.
 */
export type AlertAction =
  | (AlertActionBase & { role?: "cancel" | "default" })
  | (AlertActionBase & { role: "destructive"; actionId: ConfirmedActionId });

export interface AlertDialogProps {
  mode: ThemeMode;
  title: string;
  message?: string | undefined;
  actions: AlertAction[];
  /** A control the choice needs (a checkbox), between the message and the buttons. */
  extra?: ReactNode;
  /** Escape / scrim — normally the cancel action. */
  onDismiss: () => void;
  /** False while an action is in flight: Escape and the scrim do nothing. */
  dismissible?: boolean;
}

export function AlertDialog({
  mode,
  title,
  message,
  actions,
  extra,
  onDismiss,
  dismissible = true
}: AlertDialogProps): JSX.Element {
  const palette = paletteFor(mode);
  const windows = useUiPlatform() === "windows";
  const ordered = windows
    ? [...actions.filter((a) => a.role !== "cancel"), ...actions.filter((a) => a.role === "cancel")]
    : actions;
  return (
    <ModalSurface
      mode={mode}
      label={title}
      role="alertdialog"
      onDismiss={onDismiss}
      dismissible={dismissible}
      zIndex={layers.alert}
      initialFocus={(panel) =>
        panel.querySelector<HTMLButtonElement>('button[data-alert-role="cancel"]') ??
        panel.querySelector<HTMLButtonElement>("button:last-of-type")
      }
      panelStyle={{
        width: windows ? 320 : 272,
        padding: "20px 16px 16px",
        display: "flex",
        flexDirection: "column",
        alignItems: windows ? "stretch" : "center",
        textAlign: windows ? "start" : "center",
        gap: 10
      }}
    >
      {windows ? null : <img src="/mokun-logo.png" alt="" width={48} height={48} />}
      <strong style={{ ...roleStyle("body", "inherit") }}>{title}</strong>
      {message ? (
        <p
          style={{
            margin: 0,
            ...roleStyle("caption", "inherit"),
            whiteSpace: "pre-line",
            overflowWrap: "anywhere",
            color: palette.inkSecondary
          }}
        >
          {message}
        </p>
      ) : null}
      {extra}
      {/* A label never wraps inside its 32 px button: buttons grow to their label and stack when the row is too narrow. */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, width: "100%", marginTop: 6 }}>
        {ordered.map((action, index) => {
          const destructive = action.role === "destructive";
          return (
            <button
              key={index}
              type="button"
              data-alert-role={action.role ?? "default"}
              disabled={action.disabled}
              onClick={action.onSelect}
              className="cx-press"
              style={{
                flex: "1 0 auto",
                height: 32,
                whiteSpace: "nowrap",
                padding: `0 ${buttonSpec.sizes.medium.paddingX}px`,
                borderRadius: radii.row,
                ...sizeStyle("body"),
                fontWeight:
                  destructive || action.role === "default" ? weights.semibold : weights.medium,
                color: destructive
                  ? "#FFFFFF"
                  : action.role === "default"
                    ? palette.onAccent
                    : palette.ink,
                // Swift `MokunAlertButtonStyle`: the default action is the primary style.
                ...(destructive
                  ? { background: palette.danger }
                  : action.role === "default"
                    ? accentSurface(palette)
                    : { background: withAlpha(palette.ink, mode === "dark" ? 0.12 : 0.07) }),
                opacity: action.disabled ? 0.55 : 1
              }}
            >
              {action.label}
            </button>
          );
        })}
      </div>
    </ModalSurface>
  );
}

/** The destructive button of an alert, named by the contract action it confirms. */
export function destructiveAction(
  actionId: ConfirmedActionId,
  label: string,
  onSelect: () => void,
  disabled?: boolean
): AlertAction {
  return { label, role: "destructive", actionId, onSelect, ...(disabled ? { disabled } : {}) };
}

export interface ConfirmRequest {
  actionId: ConfirmedActionId;
  title: string;
  message?: string | undefined;
  confirmLabel: string;
  /** Instead of "Cancel" where that could be read as the action itself. */
  keepLabel?: string;
  onConfirm: () => void;
}

/**
 * The common irreversible-action alert: `ask` opens it (title, consequence,
 * Cancel, the destructive button named by the contract action), `element`
 * is rendered once by the caller. The one owner of the "ask first" state.
 */
export function useConfirmAlert(mode: ThemeMode): {
  ask: (request: ConfirmRequest) => void;
  element: JSX.Element | null;
} {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const close = (): void => setRequest(null);
  return {
    ask: setRequest,
    element: request ? (
      <AlertDialog
        mode={mode}
        title={request.title}
        message={request.message}
        onDismiss={close}
        actions={[
          {
            label: request.keepLabel ?? uiText("chat.common.cancel"),
            role: "cancel",
            onSelect: close
          },
          destructiveAction(request.actionId, request.confirmLabel, () => {
            close();
            request.onConfirm();
          })
        ]}
      />
    ) : null
  };
}
