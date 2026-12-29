/**
 * The Design preview bar's buttons and their folded rows. Which of them show,
 * and in what order, is the contract's (`ui/actions/ui-bars.ts`); this file
 * only draws one entry by id. A button without its page yet stays, disabled.
 */

import type { JSX } from "react";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { BarEntryId } from "../../ui/actions/ui-bars.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { uiText } from "../../i18n/ui-text.js";
import { shortcutLabel } from "../../application/app-menu-model.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import type { DesignBarVerb, DesignPreviewBarProps } from "./DesignPreviewBar.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { DESIGN_DEVICES, deviceMenuEntries } from "./design-preview-menus.js";
import type { DesignDevice } from "../../domain/design-zoom.js";

export function notesLabel(shown: boolean): string {
  return uiText(shown ? "designNotes.hide" : "designNotes.show");
}

/** The page's zoom chords for the tooltip: in, out, reset. */
function zoomChords(platform: DesktopPlatform): string {
  return ["+", "−", "0"].map((key) => shortcutLabel({ mods: ["mod"], key }, platform)).join(" ");
}

export interface BarButtonContext {
  mode: ThemeMode;
  platform: DesktopPlatform;
  props: DesignPreviewBarProps;
  /** The buttons show no words at this width. */
  iconsOnly: boolean;
  /** Which menu of the bar is open (its button reads expanded). */
  openMenu: string | undefined;
  onMenu: (id: "zoom" | "present", target: HTMLElement) => void;
}

/** The device the page renders at, in sight on the bar. */
function DeviceControl({ ctx }: { ctx: BarButtonContext }): JSX.Element {
  const { device, lockReason } = ctx.props;
  return (
    <SegmentedControl<DesignDevice>
      mode={ctx.mode}
      label={uiText("design.bar.menuDevice")}
      value={device?.value ?? "fit"}
      segments={DESIGN_DEVICES.map((entry) => ({
        value: entry.value,
        label: entry.label,
        glyph: entry.glyph,
        disabled: !device,
        ...(lockReason ? { help: lockReason } : {})
      }))}
      onChange={(value) => device?.onChange(value)}
    />
  );
}

/** The zoom's own menu button, titled with how large the page is drawn. */
function ZoomButton({ ctx }: { ctx: BarButtonContext }): JSX.Element {
  const { zoom, lockReason } = ctx.props;
  return (
    <ToolbarButton
      mode={ctx.mode}
      label={uiText("design.menus.zoom")}
      title={lockReason ?? uiText("design.bar.zoomHelp", { keys: zoomChords(ctx.platform) })}
      glyph="magnifying-glass"
      text={zoom?.text ?? uiText("design.menus.fit")}
      menu
      disabled={!zoom}
      aria-expanded={ctx.openMenu === "zoom"}
      onClick={(event) => ctx.onMenu("zoom", event.currentTarget)}
    />
  );
}

/** One of the bar's buttons by contract id; null for an id that is no button or an optional one the page lacks. */
export function BarButton(props: { id: BarEntryId; ctx: BarButtonContext }): JSX.Element | null {
  const { ctx } = props;
  const { mode } = ctx;
  const text = (label: string): string | undefined => (ctx.iconsOnly ? undefined : label);
  const bar = ctx.props;
  switch (props.id) {
    case "device":
      return <DeviceControl ctx={ctx} />;
    case "zoom":
      return <ZoomButton ctx={ctx} />;
    case "undo": {
      const { undo } = bar;
      return (
        <ToolbarButton
          mode={mode}
          label={undo?.reason ?? uiText("designRefine.history.undo")}
          glyph="arrow-u-up-left"
          disabled={!undo || undo.disabled}
          onClick={undo?.onUndo}
        />
      );
    }
    case "redo": {
      const { redo } = bar;
      return (
        <ToolbarButton
          mode={mode}
          label={redo?.reason ?? uiText("designRefine.history.redo")}
          glyph="arrow-u-up-right"
          disabled={!redo || redo.disabled}
          onClick={redo?.onRedo}
        />
      );
    }
    case "design.present": {
      const { present } = bar;
      const reason = bar.lockReason ?? present?.disabledReason;
      const label = reason ?? uiAction("design.present").label;
      return (
        <ToolbarButton
          mode={mode}
          label={label}
          glyph={uiAction("design.present").glyph}
          text={text(uiAction("design.present").label)}
          pressed={present?.pressed ?? false}
          disabled={!present || Boolean(reason)}
          {...(present?.menu ? { "aria-haspopup": "menu" as const } : {})}
          onClick={(event) =>
            present?.menu ? ctx.onMenu("present", event.currentTarget) : present?.onClick()
          }
        />
      );
    }
    default:
      return null;
  }
}

function verbEntry(id: string, label: string, icon: string, verb: DesignBarVerb): MenuEntry {
  return {
    kind: "item",
    id: `verb:${id}`,
    label: verb.pressed ? uiText("design.bar.verbOn", { label }) : label,
    icon,
    disabled: Boolean(verb.disabledReason),
    onSelect: verb.onClick
  };
}

/** The rows a folded button leaves in the "…" menu (none for a button the page lacks). */
export function foldedRows(id: BarEntryId, bar: DesignPreviewBarProps): MenuEntry[] {
  switch (id) {
    case "device":
      return bar.device?.applies
        ? [
            { kind: "header", id: "verb:device", label: uiText("design.bar.menuDevice") },
            ...deviceMenuEntries(bar.device.value, bar.device.onChange)
          ]
        : [];
    case "zoom":
      return bar.zoom?.entries ?? [];
    case "design.present":
      if (!bar.present) return [];
      return bar.present.menu
        ? bar.present.menu
        : [
            verbEntry(
              "present",
              uiAction("design.present").label,
              uiAction("design.present").glyph,
              bar.present
            )
          ];
    default:
      return [];
  }
}

/** The overflow's Notes row: shows or hides a deck's speaker notes; none for a page that is no deck. */
export function notesRow(bar: DesignPreviewBarProps): MenuEntry[] {
  const { notes } = bar;
  if (!notes) return [];
  return [
    {
      kind: "item",
      id: "verb:notes",
      label: notesLabel(notes.shown),
      icon: "note-pencil",
      onSelect: notes.onToggle
    }
  ];
}
