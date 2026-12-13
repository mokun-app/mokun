/**
 * The "Design system" field (Claude Design's dropdown): two lines — the label and the current
 * choice — opening a popover with a short explainer, import, a filter and every system as a card
 * with its colors (`DesignSystemChoices`, which the page panel's design-system row opens in its own
 * popover too). The systems
 * are the runtime's (`getDesignPack`, pack + imported library); this only offers them.
 */

import { SearchField } from "../../ui/primitives/TextField.js";
import { useState, type CSSProperties, type JSX } from "react";
import {
  DESIGN_SEARCH_FROM,
  matchingDesignSystems,
  type DesignSystemView
} from "../../domain/design-catalog.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  iconSizes,
  paletteFor,
  radii,
  typeScale,
  withAlpha,
  type ThemeMode,
  weights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { ComposerPopoverAnchor } from "../chat/ComposerPopover.js";
import { DesignSystemCard } from "./DesignSystemCard.js";
import { DesignSystemSections } from "./DesignSystemSections.js";
import { uiText } from "../../i18n/ui-text.js";
import { useDesignImportStatus } from "./design-import-status.js";

/** Import a design system: a folder, or a .zip / Markdown file. */
export type DesignSystemImporter = (directory: boolean) => void;

export const DESIGN_SYSTEM_EXPLAINER = uiText("design.picker.explainer");

export function DesignSystemImportButtons(props: {
  mode: ThemeMode;
  importing: boolean;
  onImport: DesignSystemImporter;
}): JSX.Element {
  const status = useDesignImportStatus();
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      <Button
        mode={props.mode}
        size="compact"
        disabled={props.importing}
        title={uiText("design.picker.importFolderTitle")}
        onClick={() => props.onImport(true)}
      >
        {props.importing
          ? (status ?? uiText("design.picker.importing"))
          : uiText("design.picker.importFolder")}
      </Button>
      <Button
        mode={props.mode}
        size="compact"
        disabled={props.importing}
        title={uiText("design.picker.importFileTitle")}
        onClick={() => props.onImport(false)}
      >
        {uiText("design.picker.importFile")}
      </Button>
    </div>
  );
}

type Palette = ReturnType<typeof paletteFor>;

/** The Design start page's two-line field trigger. */
function fieldTriggerStyle(palette: Palette, open: boolean): CSSProperties {
  return {
    display: "grid",
    gridTemplateColumns: "auto auto",
    alignItems: "center",
    columnGap: 6,
    height: 40,
    padding: "0 10px",
    borderRadius: radii.control,
    border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
    background: open ? withAlpha(palette.panelMuted, 0.6) : "transparent",
    textAlign: "start"
  };
}

/** The composer bar's design-system chip, in the mode slot. */
function chipTriggerStyle(palette: Palette): CSSProperties {
  return {
    border: `1px solid ${palette.borderSoft}`,
    background: "transparent",
    color: palette.inkSecondary
  };
}

export interface DesignSystemPickerProps {
  mode: ThemeMode;
  systems: DesignSystemView[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onImport?: DesignSystemImporter | undefined;
  onRemove?: ((id: string) => void) | undefined;
  onRename?: ((id: string, title: string) => Promise<boolean>) | undefined;
  importing: boolean;
  /** "Set up design system": the guided form, in place of the start page. */
  onSetUp?: (() => void) | undefined;
  /** `chip`: the composer bar's compact trigger; its popover rises above it. */
  variant?: "field" | "chip";
  /** `field` shows its own "Design system" caption; off where a row title already says it. */
  labelled?: boolean;
}

export interface DesignSystemChoicesProps {
  mode: ThemeMode;
  systems: DesignSystemView[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onImport?: DesignSystemImporter | undefined;
  onRemove?: ((id: string) => void) | undefined;
  onRename?: ((id: string, title: string) => Promise<boolean>) | undefined;
  importing: boolean;
  onSetUp?: (() => void) | undefined;
  /** The short line above the choices; false where the surroundings say it already. */
  explainer?: boolean | undefined;
}

/** Explainer, setup / import actions, filter, and every system as a card. */
export function DesignSystemChoices(props: DesignSystemChoicesProps): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const [query, setQuery] = useState("");
  const shown = matchingDesignSystems(props.systems, query);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {props.explainer === false ? null : (
        <p
          style={{
            margin: 0,
            ...sizeStyle("caption"),
            lineHeight: 1.45,
            color: palette.inkSecondary
          }}
        >
          {DESIGN_SYSTEM_EXPLAINER}
        </p>
      )}
      {props.onSetUp ? (
        <Button mode={mode} size="compact" variant="primary" onClick={props.onSetUp}>
          {uiText("design.picker.setUp")}
        </Button>
      ) : null}
      {props.onImport ? (
        <DesignSystemImportButtons
          mode={mode}
          importing={props.importing}
          onImport={props.onImport}
        />
      ) : null}
      {props.systems.length >= DESIGN_SEARCH_FROM ? (
        <SearchField
          mode={mode}
          size="compact"
          onClear={() => setQuery("")}
          aria-label={uiText("design.picker.filterLabel")}
          placeholder={uiText("design.picker.filterPlaceholder")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      ) : null}
      <div style={{ maxHeight: 380, overflowY: "auto", padding: 2 }}>
        <DesignSystemSections
          mode={mode}
          label={uiText("design.common.designSystem")}
          systems={shown}
          selected={props.selected}
          onSelect={props.onSelect}
          onRemove={props.onRemove}
          onRename={props.onRename}
          leading={
            <DesignSystemCard
              mode={mode}
              system={null}
              selected={props.selected === null}
              onSelect={() => props.onSelect(null)}
            />
          }
        />
      </div>
      {shown.length === 0 && query ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {uiText("design.picker.noMatch", { query })}
        </span>
      ) : null}
    </div>
  );
}

export function DesignSystemPicker(props: DesignSystemPickerProps): JSX.Element {
  const { mode } = props;
  const chip = props.variant === "chip";
  const palette = paletteFor(mode);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = ownOpen;
  const current = props.systems.find((system) => system.id === props.selected) ?? null;
  const toggle = (): void => setOwnOpen(!ownOpen);
  const trigger = (
    <button
      type="button"
      aria-label={uiText("design.common.designSystem")}
      aria-expanded={open}
      data-popover-trigger=""
      title={
        current
          ? uiText("design.picker.current", { name: current.title })
          : uiText("design.picker.choose")
      }
      className={chip ? "cx-composer-ctl cx-bar-pill" : "cx-press"}
      onClick={toggle}
      style={chip ? chipTriggerStyle(palette) : fieldTriggerStyle(palette, open)}
    >
      {chip ? null : (
        <>
          {props.labelled === false ? null : (
            <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {uiText("design.common.designSystem")}
            </span>
          )}
          <span aria-hidden="true" style={{ color: palette.inkMuted, display: "inline-flex" }}>
            <PhosphorGlyph id={open ? "caret-up" : "caret-down"} size={iconSizes.chevron} />
          </span>
        </>
      )}
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          fontSize: chip ? typeScale.caption : typeScale.label,
          fontWeight: weights.semibold,
          color: chip ? "inherit" : palette.ink,
          maxWidth: 150,
          overflow: "hidden",
          whiteSpace: "nowrap"
        }}
      >
        {current ? (
          <span aria-hidden="true" style={{ display: "inline-flex", gap: 1 }}>
            {current.swatches.slice(0, 3).map((color) => (
              <span
                key={color}
                style={{ width: 7, height: 7, borderRadius: radii.pill, background: color }}
              />
            ))}
          </span>
        ) : null}
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {current?.title ?? uiText("design.common.none")}
        </span>
      </span>
      {chip ? (
        <span aria-hidden="true" style={{ color: palette.inkMuted, display: "inline-flex" }}>
          <PhosphorGlyph id="caret-down" size={iconSizes.caption} />
        </span>
      ) : null}
    </button>
  );
  const close = (): void => setOwnOpen(false);
  return (
    <ComposerPopoverAnchor
      mode={mode}
      open={open}
      onClose={close}
      label={uiText("design.common.designSystems")}
      role="dialog"
      side={chip ? "top" : "bottom"}
      align="start"
      width={392}
      trigger={trigger}
    >
      <DesignSystemChoices
        {...props}
        onSelect={(id) => {
          props.onSelect(id);
          close();
        }}
        onSetUp={
          props.onSetUp
            ? () => {
                close();
                props.onSetUp?.();
              }
            : undefined
        }
      />
    </ComposerPopoverAnchor>
  );
}
