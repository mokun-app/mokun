/**
 * Open, rename, duplicate and delete for a design project — the overview
 * card's and the sidebar row's context menu (Swift `DesignProjectActions`).
 * The runtime owns every change (`updateChatProject`, `duplicateChatProject`,
 * `deleteProject`); this only asks and confirms.
 */

import { TextField } from "../../ui/primitives/TextField.js";
import { useState, type JSX } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";

export interface DesignProjectActionHandlers {
  open: (projectId: string) => void;
  rename: (project: ChatProjectSummary, name: string) => Promise<void>;
  duplicate: (project: ChatProjectSummary) => Promise<void>;
  remove: (project: ChatProjectSummary) => Promise<void>;
  /** The last project cannot be deleted (the runtime needs one). */
  canDelete: (project: ChatProjectSummary) => boolean;
  /** "In a chat project…": a copy in that chat project's library. */
  toChat?: (project: ChatProjectSummary) => void;
  /** "Have it built as an app…": the code project that builds the design. */
  toCode?: (project: ChatProjectSummary) => void;
  /** "Move to…" (the design's folders) at viewport coordinates; absent without folders. */
  moveTo?: (project: ChatProjectSummary, x: number, y: number) => void;
  /** A design with its own system follows its folder's again. */
  useFolderSystem?: (project: ChatProjectSummary) => Promise<void>;
  /** Whether "Use project system" applies (a design in a folder that has a system of its own). */
  canUseFolderSystem?: (project: ChatProjectSummary) => boolean;
}

export function designProjectMenuEntries(
  project: ChatProjectSummary,
  handlers: DesignProjectActionHandlers,
  ask: { rename: () => void; remove: () => void; move?: () => void }
): MenuEntry[] {
  return [
    {
      kind: "item",
      id: "open",
      label: uiText("design.project.open"),
      icon: "arrow-square-out",
      onSelect: () => handlers.open(project.id)
    },
    {
      kind: "item",
      id: "rename",
      label: uiText("design.project.rename"),
      icon: "pencil",
      onSelect: ask.rename
    },
    {
      kind: "item",
      id: "duplicate",
      label: uiText("design.project.duplicate"),
      icon: "copy",
      onSelect: () => void handlers.duplicate(project)
    },
    ...(handlers.toChat
      ? ([
          {
            kind: "item",
            id: "to-chat",
            label: uiAction("design.toChat").label,
            icon: uiAction("design.toChat").glyph,
            onSelect: () => handlers.toChat?.(project)
          }
        ] satisfies MenuEntry[])
      : []),
    ...(handlers.toCode
      ? ([
          {
            kind: "item",
            id: "to-code",
            label: uiAction("design.toCode").label,
            icon: uiAction("design.toCode").glyph,
            onSelect: () => handlers.toCode?.(project)
          }
        ] satisfies MenuEntry[])
      : []),
    ...(ask.move
      ? ([
          {
            kind: "item",
            id: "move",
            label: uiText("designFolders.menu.moveTo"),
            icon: "folder",
            onSelect: ask.move
          }
        ] satisfies MenuEntry[])
      : []),
    ...(handlers.canUseFolderSystem?.(project)
      ? ([
          {
            kind: "item",
            id: "use-folder-system",
            label: uiText("designFolders.menu.useProjectSystem"),
            icon: "palette",
            onSelect: () => void handlers.useFolderSystem?.(project)
          }
        ] satisfies MenuEntry[])
      : []),
    ...(handlers.canDelete(project)
      ? ([
          { kind: "separator", id: "sep" },
          {
            kind: "item",
            id: "delete",
            label: uiText("design.project.delete"),
            icon: "trash",
            destructive: true,
            onSelect: ask.remove
          }
        ] satisfies MenuEntry[])
      : [])
  ];
}

export interface DesignProjectMenus {
  /** Opens the menu of `project` at viewport coordinates. */
  openMenu: (project: ChatProjectSummary, x: number, y: number) => void;
  /** The rename dialog of `project` (F2 on its row). */
  startRename: (project: ChatProjectSummary) => void;
  /** The menu, rename dialog and delete confirmation; render once. */
  layer: JSX.Element | null;
}

export function useDesignProjectMenus(
  mode: ThemeMode,
  handlers: DesignProjectActionHandlers
): DesignProjectMenus {
  const [menu, setMenu] = useState<{ project: ChatProjectSummary; x: number; y: number } | null>(
    null
  );
  const [renaming, setRenaming] = useState<{ project: ChatProjectSummary; name: string } | null>(
    null
  );
  const [deleting, setDeleting] = useState<ChatProjectSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const submitRename = (): void => {
    if (!renaming) return;
    const name = renaming.name.trim();
    if (!name || name === renaming.project.name) {
      setRenaming(null);
      return;
    }
    setBusy(true);
    void handlers.rename(renaming.project, name).finally(() => {
      setBusy(false);
      setRenaming(null);
    });
  };

  const layer = (
    <>
      {menu ? (
        <ContextMenu
          mode={mode}
          label={uiText("design.common.itemActions", { name: menu.project.name })}
          x={menu.x}
          y={menu.y}
          entries={designProjectMenuEntries(menu.project, handlers, {
            rename: () => setRenaming({ project: menu.project, name: menu.project.name }),
            remove: () => setDeleting(menu.project),
            ...(handlers.moveTo
              ? { move: () => handlers.moveTo?.(menu.project, menu.x, menu.y) }
              : {})
          })}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {renaming ? (
        <Dialog
          mode={mode}
          title={uiText("design.project.renameTitle")}
          glyph="pencil"
          width={360}
          dismissible={!busy}
          onClose={() => setRenaming(null)}
          footer={
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button mode={mode} variant="ghost" onClick={() => setRenaming(null)}>
                {uiText("design.common.cancel")}
              </Button>
              <Button
                mode={mode}
                variant="primary"
                disabled={busy || !renaming.name.trim()}
                onClick={submitRename}
              >
                {uiText("design.project.renameButton")}
              </Button>
            </div>
          }
        >
          <form
            style={{ padding: "4px 16px 12px" }}
            onSubmit={(event) => {
              event.preventDefault();
              submitRename();
            }}
          >
            <TextField
              mode={mode}
              fluid
              size="large"
              aria-label={uiText("design.project.nameLabel")}
              autoFocus
              value={renaming.name}
              onChange={(event) => setRenaming({ ...renaming, name: event.target.value })}
            />
          </form>
        </Dialog>
      ) : null}
      {deleting ? (
        <AlertDialog
          mode={mode}
          title={uiText("design.project.deleteTitle", { name: deleting.name })}
          message={uiText("design.project.deleteMessage")}
          dismissible={!busy}
          onDismiss={() => setDeleting(null)}
          actions={[
            {
              label: uiText("design.common.cancel"),
              role: "cancel",
              onSelect: () => setDeleting(null)
            },
            {
              label: uiText("design.project.deleteButton"),
              role: "destructive",
              actionId: "design.project.delete",
              disabled: busy,
              onSelect: () => {
                setBusy(true);
                void handlers.remove(deleting).finally(() => {
                  setBusy(false);
                  setDeleting(null);
                });
              }
            }
          ]}
        />
      ) : null}
    </>
  );

  return {
    openMenu: (project, x, y) => setMenu({ project, x, y }),
    startRename: (project) => setRenaming({ project, name: project.name }),
    layer: menu || renaming || deleting ? layer : null
  };
}
