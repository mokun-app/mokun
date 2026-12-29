/**
 * The one dialog behind every "Open in Design" (a chat page, the Canvas, a
 * file card, a library tile, the code workspace, its explorer): where the new
 * design goes (one of the Design tab's projects, or loose), a confirm, and the
 * runtime's refusal kept in place. When a design from the same source already
 * exists the dialog offers it instead of a duplicate. All entries call the
 * same `OpenInDesignPort`; nothing navigates until the user confirms.
 */

import { useState, type JSX } from "react";
import type { DesignFolderView } from "../../domain/design-folder.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { ModalSurface } from "../../ui/primitives/Dialog.js";
import {
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { useRadioRoving } from "../design/use-radio-roving.js";
import { OpenInDesignNewProject } from "./OpenInDesignNewProject.js";

/** A new Design project: its id once the folder list holds it, else the reason it was refused. */
export type CreateFolderOutcome = { folderId: string } | { error: string };

/** What one open came to: the Design tab shows the design, the runtime refused, or a design from the same source exists. */
export type OpenInDesignOutcome =
  | { kind: "opened" }
  | { kind: "refused"; message: string }
  | { kind: "existing"; designId: string };

/** The page one "Open in Design" asks about: a chat's page, or an HTML page of the code workspace. */
export type OpenInDesignTarget =
  | { sessionId: string; ref: string; pageName: string }
  | {
      workspace: true;
      /** Workspace-relative `/` path of the page; absent: the workspace as a whole. */
      seedPage?: string | undefined;
      pageName: string;
    };

/** The Design half of "Open in Design": the folders to offer and the runtime calls. */
export interface OpenInDesignPort {
  folders: readonly DesignFolderView[];
  /** Opens the page as a design in `folderId` (null = loose); `duplicate` makes another where one exists. */
  open: (
    target: OpenInDesignTarget,
    folderId: string | null,
    duplicate: boolean
  ) => Promise<OpenInDesignOutcome>;
  /** Brings the Design tab forward on a design the runtime named. */
  openExisting: (designId: string) => void;
  /** Shows a page the open design already holds; false when the target is not one. */
  showOwn?: (target: OpenInDesignTarget) => boolean;
  /** Creates a Design project (the Design tab's own command) and re-reads the folder list. */
  createFolder: (name: string) => Promise<CreateFolderOutcome>;
}

/** The pick, the in-flight call and the refusal of one open; `onOpened` runs once the Design tab shows the page. */
export function useOpenInDesignFlow(
  onOpen: (folderId: string | null, duplicate: boolean) => Promise<OpenInDesignOutcome>,
  onOpened: () => void,
  onCreateFolder: (name: string) => Promise<CreateFolderOutcome>,
  onOpenExisting: (designId: string) => void
): {
  folderId: string | null;
  setFolderId: (folderId: string | null) => void;
  busy: boolean;
  error: string | null;
  /** The design a first try found for the same source; the dialog then offers it. */
  existing: string | null;
  clearError: () => void;
  confirm: (duplicate?: boolean) => void;
  openExisting: () => void;
  /** Creates the project and makes it the target; resolves to whether it did. */
  createFolder: (name: string) => Promise<boolean>;
} {
  const [folderId, setFolderId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);
  const confirm = (duplicate = false): void => {
    if (busy) return;
    setBusy(true);
    setError(null);
    void onOpen(folderId, duplicate)
      .then((outcome) => {
        if (outcome.kind === "refused") setError(outcome.message);
        else if (outcome.kind === "existing") setExisting(outcome.designId);
        else onOpened();
      })
      .finally(() => setBusy(false));
  };
  const openExisting = (): void => {
    if (!existing) return;
    onOpenExisting(existing);
    onOpened();
  };
  const createFolder = async (name: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      const outcome = await onCreateFolder(name);
      if ("error" in outcome) {
        setError(outcome.error);
        return false;
      }
      setFolderId(outcome.folderId);
      return true;
    } finally {
      setBusy(false);
    }
  };
  return {
    folderId,
    setFolderId,
    busy,
    error,
    existing,
    clearError: () => setError(null),
    confirm,
    openExisting,
    createFolder
  };
}

function Choice(props: {
  mode: ThemeMode;
  glyph: string;
  title: string;
  subtitle?: string;
  selected: boolean;
  onSelect: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.selected}
      tabIndex={props.selected ? 0 : -1}
      className="cx-hover-row"
      onClick={props.onSelect}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        padding: "6px 8px",
        borderRadius: radii.row,
        textAlign: "start",
        color: palette.ink,
        background: props.selected ? withAlpha(palette.accent, 0.08) : undefined
      }}
    >
      <PhosphorGlyph id={props.glyph} size={iconSizes.toolbar} />
      <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
        <span
          style={{
            ...sizeStyle("bodySmall", "medium"),
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {props.title}
        </span>
        {props.subtitle ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{props.subtitle}</span>
        ) : null}
      </span>
      {props.selected ? (
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.accent }}>
          <PhosphorGlyph id="check-circle" size={iconSizes.toolbar} />
        </span>
      ) : null}
    </button>
  );
}

export function OpenInDesignChoice(props: {
  mode: ThemeMode;
  pageName: string;
  folders: readonly DesignFolderView[];
  flow: ReturnType<typeof useOpenInDesignFlow>;
  /** Adds a Cancel button before the confirm (the dialog; the popover closes on its own). */
  onCancel?: (() => void) | undefined;
}): JSX.Element {
  const { mode, folders, flow } = props;
  const palette = paletteFor(mode);
  const roving = useRadioRoving<HTMLDivElement>(true);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.ink }}>
        {uiText("designFolders.openInDesign.title", { name: props.pageName })}
      </span>
      <fieldset disabled={flow.busy} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <div
          role="radiogroup"
          ref={roving.ref}
          onKeyDown={roving.onKeyDown}
          aria-label={uiText("designFolders.sidebar.folderList")}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            maxHeight: 220,
            overflowY: "auto"
          }}
        >
          {folders.map((folder) => (
            <Choice
              key={folder.id}
              mode={mode}
              glyph="folder"
              title={folder.name}
              selected={flow.folderId === folder.id}
              onSelect={() => flow.setFolderId(folder.id)}
            />
          ))}
          <Choice
            mode={mode}
            glyph="tray"
            title={uiText("designFolders.menu.noProject")}
            subtitle={uiText("designFolders.openInDesign.looseDesign")}
            selected={flow.folderId === null}
            onSelect={() => flow.setFolderId(null)}
          />
        </div>
        <OpenInDesignNewProject mode={mode} onCreate={flow.createFolder} />
      </fieldset>
      {flow.error ? (
        <span
          role="alert"
          data-selectable=""
          style={{ ...sizeStyle("bodySmall"), color: palette.danger, overflowWrap: "anywhere" }}
        >
          {flow.error}
        </span>
      ) : null}
      {flow.existing ? (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
          {uiText("designFolders.openInDesign.existing", { name: props.pageName })}
        </span>
      ) : null}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        {props.onCancel ? (
          <Button
            mode={mode}
            variant="secondary"
            size="compact"
            disabled={flow.busy}
            onClick={props.onCancel}
          >
            {uiText("inspector.dialog.cancel")}
          </Button>
        ) : null}
        {flow.existing ? (
          <>
            <Button
              mode={mode}
              variant="secondary"
              size="compact"
              disabled={flow.busy}
              onClick={() => flow.confirm(true)}
            >
              {uiText("designFolders.openInDesign.createAnother")}
            </Button>
            <Button
              mode={mode}
              variant="primary"
              size="compact"
              disabled={flow.busy}
              onClick={flow.openExisting}
            >
              {uiText("designFolders.openInDesign.openExisting")}
            </Button>
          </>
        ) : (
          <Button
            mode={mode}
            variant="primary"
            size="compact"
            disabled={flow.busy}
            onClick={() => flow.confirm()}
          >
            {uiAction("design.open").label}
          </Button>
        )}
      </div>
    </div>
  );
}

/** The choice as a dialog. */
export function OpenInDesignDialog(props: {
  mode: ThemeMode;
  pageName: string;
  folders: readonly DesignFolderView[];
  onOpen: (folderId: string | null, duplicate: boolean) => Promise<OpenInDesignOutcome>;
  onCreateFolder: (name: string) => Promise<CreateFolderOutcome>;
  onOpenExisting: (designId: string) => void;
  onClose: () => void;
}): JSX.Element {
  const flow = useOpenInDesignFlow(
    props.onOpen,
    props.onClose,
    props.onCreateFolder,
    props.onOpenExisting
  );
  return (
    <ModalSurface
      mode={props.mode}
      label={uiText("designFolders.openInDesign.title", { name: props.pageName })}
      onDismiss={props.onClose}
      dismissible={!flow.busy}
      panelStyle={{ width: 300, padding: 16 }}
    >
      <OpenInDesignChoice
        mode={props.mode}
        pageName={props.pageName}
        folders={props.folders}
        flow={flow}
        onCancel={props.onClose}
      />
    </ModalSurface>
  );
}

/** A list of pages sharing one dialog: `offer` asks about a page, `dialog` is the node to render, `close` drops it. */
export function useOpenInDesignTarget(
  mode: ThemeMode,
  port: OpenInDesignPort | undefined
): { offer: (target: OpenInDesignTarget) => void; close: () => void; dialog: JSX.Element | null } {
  const [target, setTarget] = useState<OpenInDesignTarget | null>(null);
  const close = (): void => setTarget(null);
  const dialog =
    target && port ? (
      <OpenInDesignDialog
        mode={mode}
        pageName={target.pageName}
        folders={port.folders}
        onOpen={(folderId, duplicate) => port.open(target, folderId, duplicate)}
        onCreateFolder={port.createFolder}
        onOpenExisting={port.openExisting}
        onClose={close}
      />
    ) : null;
  const offer = (next: OpenInDesignTarget): void => {
    if (!port?.showOwn?.(next)) setTarget(next);
  };
  return { offer, close, dialog };
}
