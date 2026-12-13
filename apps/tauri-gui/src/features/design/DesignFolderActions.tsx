/**
 * The menus and dialogs of design folders (UI: "Projects") and of moving a
 * design between them: a folder's menu (new design here, rename, design
 * system, pin, delete), the system list, "Move to…" for a design, the name
 * dialog (new / rename) and the delete confirmation. The runtime owns every
 * change (`app/use-design-folder-commands.ts`); this only asks and confirms.
 */

import { useState, type JSX } from "react";
import { isCurrentDesignSystem, type DesignSystemView } from "../../domain/design-catalog.js";
import type { DesignFolderView } from "../../domain/design-folder.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { type ThemeMode } from "../../ui/theme/tokens.js";
import type { MoveTarget } from "./design-folder-tree.js";
import { TextField } from "../../ui/primitives/TextField.js";

export interface DesignFolderMenuHandlers {
  /** The runtime's design systems (pack + imported library). */
  systems: readonly DesignSystemView[];
  isExpanded: (folderId: string) => boolean;
  toggle: (folderId: string) => void;
  newDesign: (folderId: string) => void;
  create: (name: string) => Promise<void>;
  rename: (folder: DesignFolderView, name: string) => Promise<void>;
  setPinned: (folder: DesignFolderView, pinned: boolean) => Promise<void>;
  setDesignSystem: (folder: DesignFolderView, systemId: string | null) => Promise<void>;
  remove: (folder: DesignFolderView) => Promise<void>;
  move: (design: ChatProjectSummary, folderId: string | null) => Promise<void>;
  moveTargets: (designId: string) => MoveTarget[];
}

export interface DesignFolderMenus {
  openFolderMenu: (folder: DesignFolderView, x: number, y: number) => void;
  startRename: (folder: DesignFolderView) => void;
  startCreate: () => void;
  /** "Move to…" of a design: the folders, then "No project". */
  openMoveMenu: (design: ChatProjectSummary, x: number, y: number) => void;
  /** Menus and dialogs; render once. */
  layer: JSX.Element | null;
}

type At = { x: number; y: number };
type Naming = { kind: "create" } | { kind: "rename"; folder: DesignFolderView };

export function folderMenuEntries(
  folder: DesignFolderView,
  handlers: DesignFolderMenuHandlers,
  ask: { rename: () => void; system: () => void; remove: () => void }
): MenuEntry[] {
  const expanded = handlers.isExpanded(folder.id);
  return [
    {
      kind: "item",
      id: "new",
      label: uiText("designFolders.menu.newDesignHere"),
      icon: "plus",
      onSelect: () => handlers.newDesign(folder.id)
    },
    {
      kind: "item",
      id: "toggle",
      label: expanded
        ? uiText("designFolders.sidebar.collapse")
        : uiText("designFolders.sidebar.expand"),
      icon: expanded ? "caret-up" : "caret-down",
      onSelect: () => handlers.toggle(folder.id)
    },
    { kind: "separator", id: "sep-edit" },
    {
      kind: "item",
      id: "rename",
      label: uiText("designFolders.menu.rename"),
      icon: "pencil",
      onSelect: ask.rename
    },
    {
      kind: "item",
      id: "system",
      label: uiText("designFolders.menu.designSystem"),
      icon: "palette",
      onSelect: ask.system
    },
    {
      kind: "item",
      id: "pin",
      label: folder.pinned ? uiText("designFolders.menu.unpin") : uiText("designFolders.menu.pin"),
      icon: "push-pin",
      onSelect: () => void handlers.setPinned(folder, folder.pinned !== true)
    },
    { kind: "separator", id: "sep-delete" },
    {
      kind: "item",
      id: "delete",
      label: uiText("designFolders.menu.delete"),
      icon: "trash",
      destructive: true,
      onSelect: ask.remove
    }
  ];
}

export function folderSystemEntries(
  folder: DesignFolderView,
  systems: readonly DesignSystemView[],
  pick: (systemId: string | null) => void
): MenuEntry[] {
  const hasSystem = Boolean(folder.designSystem || folder.importedDesignSystem);
  return [
    {
      kind: "header",
      id: "title",
      label: uiText("designFolders.system.header", { name: folder.name })
    },
    { kind: "header", id: "note", label: uiText("designFolders.system.note"), note: true },
    {
      kind: "item",
      id: "none",
      label: uiText("designFolders.system.none"),
      icon: hasSystem ? undefined : "check",
      onSelect: () => pick(null)
    },
    ...systems.map(
      (system): MenuEntry => ({
        kind: "item",
        id: system.id,
        label: system.title,
        icon: isCurrentDesignSystem(system, folder) ? "check" : undefined,
        onSelect: () => pick(system.id)
      })
    )
  ];
}

export function moveEntries(
  design: ChatProjectSummary,
  targets: readonly MoveTarget[],
  move: (folderId: string | null) => void
): MenuEntry[] {
  return [
    {
      kind: "header",
      id: "title",
      label: uiText("designFolders.menu.moveHeader", { name: design.name })
    },
    ...targets.map(
      (target): MenuEntry => ({
        kind: "item",
        id: target.folderId ?? "none",
        label: target.name ?? uiText("designFolders.menu.noProject"),
        icon: target.current ? "check" : target.folderId ? "folder" : undefined,
        disabled: target.current,
        onSelect: () => move(target.folderId)
      })
    )
  ];
}

export function useDesignFolderMenus(
  mode: ThemeMode,
  handlers: DesignFolderMenuHandlers
): DesignFolderMenus {
  const [folderMenu, setFolderMenu] = useState<(At & { folder: DesignFolderView }) | null>(null);
  const [systemMenu, setSystemMenu] = useState<(At & { folder: DesignFolderView }) | null>(null);
  const [moveMenu, setMoveMenu] = useState<(At & { design: ChatProjectSummary }) | null>(null);
  const [naming, setNaming] = useState<(Naming & { name: string }) | null>(null);
  const [deleting, setDeleting] = useState<DesignFolderView | null>(null);
  const [busy, setBusy] = useState(false);

  const settle = (work: Promise<void>, done: () => void): void => {
    setBusy(true);
    void work.finally(() => {
      setBusy(false);
      done();
    });
  };
  const submitName = (): void => {
    if (!naming) return;
    const name = naming.name.trim();
    if (!name || (naming.kind === "rename" && name === naming.folder.name)) {
      setNaming(null);
      return;
    }
    settle(
      naming.kind === "create" ? handlers.create(name) : handlers.rename(naming.folder, name),
      () => setNaming(null)
    );
  };

  const layer = (
    <>
      {folderMenu ? (
        <ContextMenu
          mode={mode}
          label={uiText("design.common.itemActions", { name: folderMenu.folder.name })}
          x={folderMenu.x}
          y={folderMenu.y}
          entries={folderMenuEntries(folderMenu.folder, handlers, {
            rename: () =>
              setNaming({
                kind: "rename",
                folder: folderMenu.folder,
                name: folderMenu.folder.name
              }),
            system: () => setSystemMenu(folderMenu),
            remove: () => setDeleting(folderMenu.folder)
          })}
          onClose={() => setFolderMenu(null)}
        />
      ) : null}
      {systemMenu ? (
        <ContextMenu
          mode={mode}
          label={uiText("designFolders.menu.designSystem")}
          x={systemMenu.x}
          y={systemMenu.y}
          entries={folderSystemEntries(
            systemMenu.folder,
            handlers.systems,
            (id) => void handlers.setDesignSystem(systemMenu.folder, id)
          )}
          onClose={() => setSystemMenu(null)}
        />
      ) : null}
      {moveMenu ? (
        <ContextMenu
          mode={mode}
          label={uiText("designFolders.menu.moveTo")}
          x={moveMenu.x}
          y={moveMenu.y}
          entries={moveEntries(
            moveMenu.design,
            handlers.moveTargets(moveMenu.design.id),
            (id) => void handlers.move(moveMenu.design, id)
          )}
          onClose={() => setMoveMenu(null)}
        />
      ) : null}
      {naming ? (
        <NameDialog
          mode={mode}
          creating={naming.kind === "create"}
          name={naming.name}
          busy={busy}
          onName={(name) => setNaming({ ...naming, name })}
          onSubmit={submitName}
          onClose={() => setNaming(null)}
        />
      ) : null}
      {deleting ? (
        <AlertDialog
          mode={mode}
          title={uiText("designFolders.dialog.deleteTitle", { name: deleting.name })}
          message={uiText("designFolders.dialog.deleteMessage")}
          dismissible={!busy}
          onDismiss={() => setDeleting(null)}
          actions={[
            {
              label: uiText("design.common.cancel"),
              role: "cancel",
              onSelect: () => setDeleting(null)
            },
            {
              label: uiText("designFolders.dialog.deleteButton"),
              role: "destructive",
              actionId: "design.folder.delete",
              disabled: busy,
              onSelect: () => settle(handlers.remove(deleting), () => setDeleting(null))
            }
          ]}
        />
      ) : null}
    </>
  );

  return {
    openFolderMenu: (folder, x, y) => setFolderMenu({ folder, x, y }),
    startRename: (folder) => setNaming({ kind: "rename", folder, name: folder.name }),
    startCreate: () => setNaming({ kind: "create", name: "" }),
    openMoveMenu: (design, x, y) => setMoveMenu({ design, x, y }),
    layer: folderMenu || systemMenu || moveMenu || naming || deleting ? layer : null
  };
}

function NameDialog(props: {
  mode: ThemeMode;
  creating: boolean;
  name: string;
  busy: boolean;
  onName: (name: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}): JSX.Element {
  const { mode } = props;
  return (
    <Dialog
      mode={mode}
      title={
        props.creating
          ? uiText("designFolders.dialog.newTitle")
          : uiText("designFolders.dialog.renameTitle")
      }
      glyph={props.creating ? "plus" : "pencil"}
      width={360}
      dismissible={!props.busy}
      onClose={props.onClose}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button mode={mode} variant="ghost" onClick={props.onClose}>
            {uiText("design.common.cancel")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            disabled={props.busy || !props.name.trim()}
            onClick={props.onSubmit}
          >
            {props.creating
              ? uiText("designFolders.dialog.newButton")
              : uiText("designFolders.dialog.renameButton")}
          </Button>
        </div>
      }
    >
      <form
        style={{ padding: "4px 16px 12px" }}
        onSubmit={(event) => {
          event.preventDefault();
          props.onSubmit();
        }}
      >
        <TextField
          mode={mode}
          fluid
          size="large"
          aria-label={uiText("designFolders.dialog.nameLabel")}
          placeholder={props.creating ? uiText("designFolders.dialog.namePlaceholder") : undefined}
          autoFocus
          value={props.name}
          onChange={(event) => props.onName(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
