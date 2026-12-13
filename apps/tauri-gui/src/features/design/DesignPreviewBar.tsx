/**
 * Toolbar of the Design tab's live preview — the browser card's only chrome
 * (`BrowserPane` `accessory`), in the browser header's zones: back, Undo and
 * Redo, the page field, the mode switch, the view buttons, Share as the
 * primary, a "…" overflow, the fill-the-window and page-panel toggles. Their
 * order, the overflow's rows and what folds into "…" at narrow widths come
 * from the `design.preview` bar of `contracts/ui-actions.json`
 * (`ui/actions/ui-bars.ts`); every control is a real button (keyboard
 * reachable). The entries come from `design-preview-menus.ts`; the runtime
 * owns what each one does.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import {
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type ReactNode,
  type RefObject
} from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import { useBarFieldRoom } from "./use-bar-field-room.js";
import {
  opacity,
  paletteFor,
  type ThemeMode,
  iconSizes,
  tileSizes,
  sizeStyle,
  withAlpha
} from "../../ui/theme/tokens.js";
import { CHROME_ROW } from "../chat/ChatCanvasPane.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { UI_BARS, barOverflow, resolveBar, type BarEntryId } from "../../ui/actions/ui-bars.js";
import type { DriftBadgeView } from "../../domain/design-drift.js";
import { DriftMark } from "../chat/DriftMark.js";
import { ProvenanceChip, type ProvenanceChipProps } from "../chat/ProvenanceChip.js";
import type { PageFieldTrail } from "../../domain/design-page-field.js";
import type { DesignMode } from "../../app/use-design-select.js";
import { BarButton, foldedRows, notesRow } from "./DesignBarButtons.js";
import { ModeSwitch, PageField } from "./DesignBarParts.js";
import { useUiPlatform } from "../../ui/ui-platform.js";

export type { DesignExportFormat } from "../../domain/design-catalog.js";

export interface DesignBarVerb {
  onClick: () => void;
  pressed?: boolean;
  /** Why it is unavailable right now (an earlier version is shown); disables it. */
  disabledReason?: string | null;
  /** Choices the verb opens instead of acting at once (Present: this page / all variants). */
  menu?: MenuEntry[];
  /** Spoken name when it carries more than its label (the comment count). */
  name?: string;
}

export interface DesignPreviewBarProps {
  mode: ThemeMode;
  /** "Variant ▾": the shown page's name and the menu; null before the first page. */
  variant: {
    text: string;
    entries: MenuEntry[];
    /** The field's trailing end (a deck's slide position, a film's scene and time) and a deck's steps. */
    trail?: PageFieldTrail | null | undefined;
    onStep?: ((direction: -1 | 1) => void) | undefined;
    /** The shown page is outdated by a design-system change; the title lists what changed, `update` rebuilds the pages. */
    outdated?: DriftBadgeView | undefined;
  } | null;
  /** Where the shown page was copied from (the `provenance` chip); null for a page that is no copy. */
  provenance?: ProvenanceChipProps | null;
  device: { text: string; glyph: string; entries: MenuEntry[] } | null;
  /** Takes the page's last change back; disabled while there is nothing to undo. */
  undo?: { onUndo: () => void; disabled: boolean } | null;
  /** Takes the undone change forward again; disabled while there is nothing to redo. */
  redo?: { onRedo: () => void; disabled: boolean } | null;
  /** The mode switch: what a click on the page does. */
  pageMode: { value: DesignMode; onChange: (value: DesignMode) => void };
  present: DesignBarVerb | null;
  /** Share's entries (exports + Continue in Code); `busy` while an export runs. */
  share: { entries: MenuEntry[]; busy: boolean; disabledReason?: string | null } | null;
  /** The "…" menu's own rows by contract id; the bar orders them and puts the folded buttons first. */
  overflow: Partial<Record<BarEntryId, MenuEntry>>;
  /** Show / Hide Notes for a deck page's speaker-notes pane (a row of "…"); null for a page that is no deck. */
  notes?: { shown: boolean; onToggle: () => void } | null;
  /** The fill-the-window toggle at the bar's end, at every width; null: the preview cannot fill. */
  fill?: { expanded: boolean; onToggle: () => void } | null;
  /** The page panel's toggle after the fill toggle; `shown` while the panel is on screen. */
  panel?: { shown: boolean; onToggle: () => void } | null;
  /** An export under way: its line (with Cancel) under the bar. */
  exportProgress?: { text: string; onCancel: () => void } | null;
  /** Last failed action, shown under the bar until dismissed. */
  error?: { text: string; onDismiss: () => void } | null;
  /** A short confirmation (export saved, …) under the bar, with its dismiss. */
  notice?: { text: string; onDismiss: () => void } | null;
  /** What Mokun does right now (the live turn's step), while a run is going. */
  working?: string | null;
  /** A newer page arrived while an earlier pick is shown: "View" follows it. */
  onViewNewest?: (() => void) | null;
  /** Full-width strip under the bar (the History banner). */
  banner?: ReactNode;
  /** Dialogs owned by the bar's actions (markup, confirmations). */
  dialog?: ReactNode;
  /** A second step of Share (a recording's length), opened where Share was. */
  shareFollowUp?: { entries: MenuEntry[]; onClose: () => void } | null;
}

type OpenMenu = {
  id: "variant" | "device" | "share" | "more" | "present";
  x: number;
  y: number;
} | null;

export function DesignPreviewBar(props: DesignPreviewBarProps): JSX.Element {
  const { mode } = props;
  const [barRef, width] = useElementWidth<HTMLDivElement>();
  const present: BarEntryId[] = [
    ...(props.variant?.outdated ? (["drift"] as const) : []),
    ...(props.provenance ? (["provenance"] as const) : []),
    ...(props.notes ? (["notes"] as const) : []),
    ...(props.overflow.addToLibrary ? (["addToLibrary"] as const) : [])
  ];
  const fieldRef = useRef<HTMLDivElement | null>(null);
  const roomy = useBarFieldRoom("design.preview", barRef, fieldRef, width, present);
  const layout = resolveBar("design.preview", roomy, present);
  const platform = useUiPlatform();
  const [menu, setMenu] = useState<OpenMenu>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  // Where Share last opened: its follow-up step opens there too.
  const shareAt = useRef<{ x: number; y: number } | null>(null);
  const openAt = (id: NonNullable<OpenMenu>["id"], target: HTMLElement): void => {
    if (menu?.id === id) {
      setMenu(null);
      return;
    }
    anchorRef.current = target;
    const box = target.getBoundingClientRect();
    const at = {
      x: id === "share" || id === "more" ? box.right - 220 : box.left,
      y: box.bottom + 4
    };
    if (id === "share") shareAt.current = at;
    setMenu({ id, ...at });
  };
  const entries = barMenuEntries(props, moreEntries(props, layout.folded, present));
  const bar = UI_BARS["design.preview"];
  const caption = {
    minWidth: 0,
    ...sizeStyle("caption"),
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis"
  } as const;
  const context = {
    mode,
    platform,
    props,
    iconsOnly: layout.iconsOnly,
    openMenu: menu?.id,
    onMenu: (id: "device" | "present", target: HTMLElement) => openAt(id, target)
  };

  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
      <div ref={barRef} role="toolbar" aria-label={uiText("design.bar.label")} style={CHROME_ROW}>
        {bar.start.map((id) => (
          <BarButton key={id} id={id} ctx={context} />
        ))}
        {props.variant ? (
          <PageField
            fieldRef={fieldRef}
            mode={mode}
            text={props.variant.text}
            open={menu?.id === "variant"}
            onOpen={(target) => openAt("variant", target)}
            trail={props.variant.trail}
            onStep={props.variant.onStep}
          />
        ) : (
          <span style={{ flex: 1 }} />
        )}
        {props.variant?.outdated ? <DriftMark mode={mode} view={props.variant.outdated} /> : null}
        {props.provenance ? <ProvenanceChip mode={mode} {...props.provenance} /> : null}
        <BarStatus
          mode={mode}
          onViewNewest={props.onViewNewest}
          working={props.working}
          caption={caption}
        />
        <ModeSwitch
          mode={mode}
          value={props.pageMode.value}
          onChange={props.pageMode.onChange}
          iconsOnly={layout.modesIconsOnly}
          disabled={!props.variant}
        />
        {layout.visible.map((id) => (
          <BarButton key={id} id={id} ctx={context} />
        ))}
        <ShareButton
          mode={mode}
          share={props.share}
          compact={layout.compactPrimary}
          open={menu?.id === "share"}
          onOpen={(target) => openAt("share", target)}
        />
        {entries.more.length > 0 ? (
          <ToolbarButton
            mode={mode}
            label={uiText("design.bar.more")}
            glyph="dots-three"
            aria-haspopup="menu"
            aria-expanded={menu?.id === "more"}
            onClick={(event) => openAt("more", event.currentTarget)}
          />
        ) : null}
        {props.fill ? (
          <ToolbarButton
            mode={mode}
            {...uiAction("pane.fill", props.fill.expanded)}
            pressed={props.fill.expanded}
            onClick={props.fill.onToggle}
          />
        ) : null}
        {props.panel ? (
          <ToolbarButton
            mode={mode}
            {...uiAction("design.panel", props.panel.shown)}
            pressed={props.panel.shown}
            style={{ transform: "scaleX(-1)" }}
            onClick={props.panel.onToggle}
          />
        ) : null}
      </div>
      <StatusStrip
        mode={mode}
        error={props.error}
        progress={props.exportProgress}
        notice={props.notice}
      />
      {props.banner ?? null}
      {props.dialog ?? null}
      <BarMenus
        mode={mode}
        open={menu}
        entries={entries}
        anchorRef={anchorRef}
        shareAt={shareAt.current}
        shareFollowUp={props.shareFollowUp}
        onClose={() => setMenu(null)}
      />
    </div>
  );
}

/** The "…" menu: the folded buttons' rows, then the contract's own rows in its order. */
function moreEntries(
  props: DesignPreviewBarProps,
  folded: readonly BarEntryId[],
  present: readonly BarEntryId[]
): MenuEntry[] {
  const head = folded.flatMap((id) => foldedRows(id, props));
  const own = barOverflow("design.preview", present).flatMap((id) =>
    id === "notes" ? notesRow(props) : (props.overflow[id] ?? [])
  );
  return head.length > 0 && own.length > 0
    ? [...head, { kind: "separator", id: "verbs" }, ...own]
    : [...head, ...own];
}

/** What each of the bar's menus lists. */
function barMenuEntries(
  props: DesignPreviewBarProps,
  more: MenuEntry[]
): Record<NonNullable<OpenMenu>["id"], MenuEntry[]> {
  return {
    variant: props.variant?.entries ?? [],
    device: props.device?.entries ?? [],
    share: props.share?.entries ?? [],
    present: props.present?.menu ?? [],
    more
  };
}

/** The primary Share verb: opens the export / hand-off menu, a spinner while an export runs. */
function ShareButton(props: {
  mode: ThemeMode;
  share: DesignPreviewBarProps["share"];
  compact: boolean;
  open: boolean;
  onOpen: (target: HTMLElement) => void;
}): JSX.Element {
  const { mode, share } = props;
  const action = uiAction("design.share");
  return (
    <Button
      mode={mode}
      size="compact"
      variant="primary"
      aria-haspopup="menu"
      aria-expanded={props.open}
      disabled={!share || share.entries.length === 0 || Boolean(share.disabledReason)}
      title={share?.disabledReason ?? action.label}
      onClick={(event) => props.onOpen(event.currentTarget)}
      style={{ marginInlineStart: 4 }}
    >
      {share?.busy ? (
        <Spinner size="mini" label={uiText("design.bar.exporting")} tone="inherit" />
      ) : (
        <PhosphorGlyph id={action.glyph} size={iconSizes.caption} />
      )}
      {props.compact ? null : action.label}
    </Button>
  );
}

/** What Mokun is doing, or the chip that follows a newer page — the only status that stays in the bar. */
function BarStatus(props: {
  mode: ThemeMode;
  onViewNewest: DesignPreviewBarProps["onViewNewest"];
  working: DesignPreviewBarProps["working"];
  caption: CSSProperties;
}): JSX.Element {
  const { mode, caption } = props;
  const palette = paletteFor(mode);
  return (
    <span
      role="status"
      style={{ ...caption, display: "inline-flex", gap: 6, alignItems: "center" }}
    >
      {props.onViewNewest ? (
        <Button mode={mode} size="compact" variant="secondary" onClick={props.onViewNewest}>
          {uiText("design.bar.newVersion")}
        </Button>
      ) : props.working ? (
        <span title={props.working} style={{ ...caption, color: palette.inkMuted }}>
          <Spinner size="mini" tone="inherit" gap={6} />
          {props.working}
        </span>
      ) : null}
    </span>
  );
}

/**
 * The line under the bar, never squeezed between its controls: a failure, an
 * export under way (with Cancel) or a confirmation, in that order.
 */
function StatusStrip(props: {
  mode: ThemeMode;
  error: DesignPreviewBarProps["error"];
  progress: DesignPreviewBarProps["exportProgress"];
  notice: DesignPreviewBarProps["notice"];
}): JSX.Element | null {
  const { mode, error, progress, notice } = props;
  const palette = paletteFor(mode);
  const text = {
    flex: 1,
    minWidth: 0,
    ...sizeStyle("caption", "medium"),
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 2,
    overflow: "hidden"
  } as const;
  const strip = {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "2px 6px 2px 12px",
    background: withAlpha(palette.panelMuted, opacity.dimmed)
  } as const;
  const dismiss = (onClick: () => void): JSX.Element => (
    <ToolbarButton
      mode={mode}
      label={uiText("design.bar.dismiss")}
      glyph="x"
      size={tileSizes.xs}
      glyphSize={iconSizes.chevron}
      onClick={onClick}
    />
  );
  if (error) {
    return (
      <div style={strip}>
        <span role="alert" title={error.text} style={{ ...text, color: palette.danger }}>
          {error.text}
        </span>
        {dismiss(error.onDismiss)}
      </div>
    );
  }
  if (progress) {
    return (
      <div role="status" style={strip}>
        <Spinner size="mini" tone="inherit" />
        <span style={{ ...text, color: palette.inkSecondary }}>{progress.text}</span>
        <Button mode={mode} size="compact" variant="secondary" onClick={progress.onCancel}>
          {uiText("design.bar.cancel")}
        </Button>
      </div>
    );
  }
  if (notice) {
    return (
      <div role="status" style={strip}>
        <span title={notice.text} style={{ ...text, color: palette.inkSecondary }}>
          {notice.text}
        </span>
        {dismiss(notice.onDismiss)}
      </div>
    );
  }
  return null;
}

const MENU_LABELS = {
  variant: uiText("design.bar.menuVariants"),
  device: uiText("design.bar.menuDevice"),
  share: uiAction("design.share").label,
  present: uiAction("design.present").label,
  more: uiText("design.bar.menuMore")
};

/** The open menu of the bar, and Share's second step where Share opened. */
function BarMenus(props: {
  mode: ThemeMode;
  open: OpenMenu;
  entries: Record<NonNullable<OpenMenu>["id"], MenuEntry[]>;
  anchorRef: RefObject<HTMLElement | null>;
  shareAt: { x: number; y: number } | null;
  shareFollowUp: DesignPreviewBarProps["shareFollowUp"];
  onClose: () => void;
}): JSX.Element {
  const { mode, open, shareAt, shareFollowUp } = props;
  return (
    <>
      {open && props.entries[open.id].length > 0 ? (
        <ContextMenu
          mode={mode}
          label={MENU_LABELS[open.id]}
          x={open.x}
          y={open.y}
          entries={props.entries[open.id].map((entry) =>
            entry.kind === "item"
              ? {
                  ...entry,
                  onSelect: () => {
                    props.onClose();
                    entry.onSelect();
                  }
                }
              : entry
          )}
          anchorRef={props.anchorRef}
          initialFocus="first"
          onClose={props.onClose}
        />
      ) : null}
      {shareFollowUp && shareAt ? (
        <ContextMenu
          mode={mode}
          label={uiText("design.bar.videoLength")}
          x={shareAt.x}
          y={shareAt.y}
          entries={shareFollowUp.entries}
          anchorRef={props.anchorRef}
          initialFocus="first"
          onClose={shareFollowUp.onClose}
        />
      ) : null}
    </>
  );
}
