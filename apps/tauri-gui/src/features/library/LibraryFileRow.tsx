/**
 * One file of a project's files list: its kind, its name over one muted line (where it came from, when
 * it changed, how big), its state on the right — In project, Only in its chat, In context — and what it
 * offers (Save to project, a menu). Swift `LibraryFileList` row.
 */

import { useRef, useState, type JSX } from "react";
import { artifactKindIcon, artifactKindOf, artifactKindTint } from "../../domain/artifact-kind.js";
import { platformCopy } from "../../domain/capabilities.js";
import { uiText } from "../../i18n/ui-text.js";
import { useUiPlatform } from "../../ui/ui-platform.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  tintColor,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import { libraryRowActions } from "./library-row-actions.js";
import { libraryFileName, type LibraryEntry } from "./library-model.js";

export interface LibraryFileRowProps {
  mode: ThemeMode;
  entry: LibraryEntry;
  /** The muted line under the name: origin, date, size. */
  meta: string;
  /** The file lives in the chats-without-a-project space: its Save goes to the Library. */
  loose: boolean;
  /** A hairline above the row, but for the first of a list. */
  separated: boolean;
  /** A change to the files is in flight: the actions wait. */
  busy: boolean;
  /** The chat a delete goes through (`chatForEntry`). */
  removalChat: string | null;
  /** The entry opens in the Canvas or the system opener. */
  openLabel: string;
  onOpen: () => void;
  onKeep: () => void;
  onKeepAndContext: () => void;
  onSetInContext: (inContext: boolean) => void;
  onDelete: (sessionId: string) => void;
  onGoToChat?: (() => void) | undefined;
  onReveal?: (() => void) | undefined;
  onOpenInDesign?: (() => void) | undefined;
  revealLabel?: string | undefined;
}

function rowMenu(props: LibraryFileRowProps, revealLabel: string): MenuEntry[] {
  const actions = libraryRowActions(props.entry, props.removalChat);
  const item = (id: string, label: string, icon: string, onSelect: () => void, rest = {}) =>
    ({ kind: "item", id, label, icon, onSelect, ...rest }) satisfies MenuEntry;
  const entries: MenuEntry[] = [item("open", props.openLabel, "arrow-square-out", props.onOpen)];
  if (props.onOpenInDesign) {
    entries.push(
      item(
        "design",
        uiAction("design.open").label,
        uiAction("design.open").glyph,
        props.onOpenInDesign
      )
    );
  }
  if (props.onReveal) {
    entries.push(item("reveal", props.revealLabel ?? revealLabel, "folder-open", props.onReveal));
  }
  if (props.onGoToChat) {
    entries.push(item("chat", uiText("library.goToChat"), "chat-circle", props.onGoToChat));
  }
  const contextLabel = {
    add: uiText("library.alwaysInContext"),
    remove: uiText("library.removeFromContext"),
    keepAndAdd: uiText("library.keepAndContext")
  };
  if (actions.context || actions.keep || actions.deleteThrough) {
    entries.push({ kind: "separator", id: "sep" });
  }
  if (actions.keep)
    entries.push(
      item(
        "keep",
        uiText(props.loose ? "library.keepLoose" : "library.keep"),
        "bookmark-simple",
        props.onKeep,
        {
          disabled: props.busy
        }
      )
    );
  if (actions.context) {
    const kind = actions.context;
    entries.push(
      item(
        "context",
        contextLabel[kind],
        "brain",
        () => {
          if (kind === "keepAndAdd") props.onKeepAndContext();
          else props.onSetInContext(kind === "add");
        },
        { disabled: props.busy }
      )
    );
  }
  const through = actions.deleteThrough;
  if (through) {
    entries.push(
      item("delete", uiText("library.deleteEntry"), "trash", () => props.onDelete(through), {
        destructive: true,
        disabled: props.busy
      })
    );
  }
  return entries;
}

export function LibraryFileRow(props: LibraryFileRowProps): JSX.Element {
  const platform = useUiPlatform();
  const { mode, entry } = props;
  const palette = paletteFor(mode);
  const kind = artifactKindOf(entry.path);
  const tint = tintColor(mode, artifactKindTint(kind));
  const actions = libraryRowActions(entry, props.removalChat);
  const anchor = useRef<HTMLDivElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const kept = entry.area === "library";
  const ellipsis = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
  return (
    <li>
      {props.separated ? <Divider mode={mode} /> : null}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "10px 12px"
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: tileSizes.md,
            height: tileSizes.md,
            borderRadius: radii.tile,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            color: tint,
            background: withAlpha(tint, 0.12)
          }}
        >
          <PhosphorGlyph id={artifactKindIcon(kind)} size={iconSizes.control} />
        </span>
        <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
          <button
            type="button"
            onClick={props.onOpen}
            title={entry.path}
            style={{
              all: "unset",
              cursor: "default",
              ...tierStyle(mode, "row"),
              minWidth: 0,
              ...ellipsis
            }}
          >
            {libraryFileName(entry)}
          </button>
          <span style={{ ...tierStyle(mode, "detail"), ...ellipsis }}>{props.meta}</span>
        </div>
        <div
          ref={anchor}
          style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8 }}
        >
          {entry.inContext ? (
            <Chip mode={mode} size="compact" tone="accent">
              {uiText("library.inContext")}
            </Chip>
          ) : null}
          {kept ? (
            <Chip mode={mode} size="compact" tone="success">
              {uiText(props.loose ? "library.keptLoose" : "library.kept")}
            </Chip>
          ) : entry.area === "session" ? (
            <span
              style={{ ...sizeStyle("caption"), color: palette.inkMuted, whiteSpace: "nowrap" }}
            >
              {uiText("library.onlyInChat")}
            </span>
          ) : null}
          {actions.keep ? (
            <Button mode={mode} size="compact" disabled={props.busy} onClick={props.onKeep}>
              {uiText(props.loose ? "library.keepLoose" : "library.keep")}
            </Button>
          ) : null}
          <ToolbarButton
            mode={mode}
            label={uiText("library.fileActions", { name: libraryFileName(entry) })}
            glyph="dots-three"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setMenuAt({ x: box.left, y: box.bottom + 4 });
            }}
          />
        </div>
      </div>
      {menuAt ? (
        <ContextMenu
          mode={mode}
          label={uiText("library.fileActions", { name: libraryFileName(entry) })}
          x={menuAt.x}
          y={menuAt.y}
          anchorRef={anchor}
          onClose={() => setMenuAt(null)}
          entries={rowMenu(props, platformCopy(platform).revealInFileManager)}
        />
      ) : null}
    </li>
  );
}
