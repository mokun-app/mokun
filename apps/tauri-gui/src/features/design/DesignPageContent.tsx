/**
 * What the page panel's Change tab shows (Swift `DesignPagePanelTabs.swift`): the picked element's
 * fields while one is picked, else the page — its controls, its look and the design system it
 * follows. Comments and History are the comments panel and the versions panel as they are
 * (`app/design-page-panel-node.tsx` puts them in).
 */

import type { JSX, ReactNode } from "react";
import type { DesignCatalogPreviewLoader } from "../../app/use-design-catalog-previews.js";
import type { DesignEdit } from "../../app/use-design-edit.js";
import type { DesignImageControls } from "../../app/use-design-image-controls.js";
import type { DesignSystemView } from "../../domain/design-catalog.js";
import { uiText } from "../../i18n/ui-text.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { PanelStack } from "../../ui/primitives/PanelList.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import { paletteFor, radii, sizeStyle, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import { DesignEditView } from "./DesignEditView.js";
import type { QuickEditRun } from "./DesignQuickEdit.js";
import { DesignPageLook, DesignPageTokens } from "./DesignPageLook.js";
import { DesignSystemRow } from "./DesignSystemRow.js";
import { DesignControlsSection } from "./DesignTokenSection.js";

/**
 * Inset of the content from the panel edge.
 * @provenance design
 */
const CONTENT_PADDING = 12;

/** The picked element's fields, by section. */
export function DesignPageSelection(props: {
  mode: ThemeMode;
  edit: DesignEdit;
  image?: DesignImageControls | undefined;
  /** Set when the element cannot be changed by hand: the sentence that asks Mokun instead. */
  ask?: QuickEditRun | undefined;
}): JSX.Element {
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: CONTENT_PADDING }}>
      <DesignEditView mode={props.mode} edit={props.edit} image={props.image} ask={props.ask} />
    </div>
  );
}

function PageHeading(props: { mode: ThemeMode; label: string | null }): JSX.Element {
  return (
    <header style={{ display: "grid", gap: 2 }}>
      <h2 style={{ margin: 0, ...tierStyle(props.mode, "title") }}>
        {uiText("design.pagePanel.page")}
      </h2>
      <span style={tierStyle(props.mode, "detail")}>
        {props.label === null
          ? uiText("design.pagePanel.wholePage")
          : uiText("design.pagePanel.pageCaption", { name: props.label })}
      </span>
    </header>
  );
}

/** The one-line way to the element: a click picks, a double-click types. */
function PageTip(props: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <p
      style={{
        margin: 0,
        padding: 12,
        ...sizeStyle("caption"),
        color: palette.inkSecondary,
        borderRadius: radii.card,
        border: `1px dashed ${withAlpha(palette.border, 0.8)}`
      }}
    >
      {uiText("design.pagePanel.tip")}
    </p>
  );
}

function note(mode: ThemeMode, text: string): JSX.Element {
  return <span style={{ ...sizeStyle("caption"), color: paletteFor(mode).inkMuted }}>{text}</span>;
}

/** The page's controls and look, or why they wait; the design system stays below the scroll. */
export function DesignPageStyle(props: {
  mode: ThemeMode;
  edit: DesignEdit;
  /** The shown page's name, as the bar's page field reads it. */
  pageLabel: string | null;
  /** Clicking picks an element only in Edit mode; the tip is shown then. */
  picksOnClick: boolean;
  /** Why the page's values wait right now (an earlier version or a draft is shown). */
  lock: string | null;
  systems: {
    list: DesignSystemView[];
    selected: string | null;
    onSelect: (id: string | null) => void;
    loader?: DesignCatalogPreviewLoader | undefined;
  } | null;
}): JSX.Element {
  const { mode, edit } = props;
  const body: ReactNode =
    props.lock !== null ? (
      <div>{note(mode, props.lock)}</div>
    ) : edit.hasTokens === false ? (
      <div>{note(mode, uiText("design.edit.noTokens"))}</div>
    ) : (
      <>
        {edit.tweaks.length > 0 ? <DesignControlsSection mode={mode} edit={edit} /> : null}
        {edit.tokens.length > 0 ? (
          <h2 style={{ margin: 0, ...tierStyle(mode, "title") }}>
            {uiText("design.pagePanel.wholeStyle")}
          </h2>
        ) : null}
        {edit.tokens.some((token) => token.kind === "color") ? (
          <DesignPageLook mode={mode} edit={edit} />
        ) : null}
        <DesignPageTokens mode={mode} edit={edit} />
      </>
    );
  return (
    <>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: CONTENT_PADDING,
          display: "grid",
          gap: 14,
          alignContent: "start"
        }}
      >
        <PageHeading mode={mode} label={props.pageLabel} />
        <PanelStack mode={mode}>
          {props.picksOnClick ? <PageTip mode={mode} /> : null}
          {body}
        </PanelStack>
      </div>
      {props.systems ? (
        // Below the scroll, so the picker's popover is not clipped by it.
        <div>
          <Divider mode={mode} strength="section" />
          <div style={{ padding: CONTENT_PADDING }}>
            <DesignSystemRow
              mode={mode}
              systems={props.systems.list}
              selected={props.systems.selected}
              onSelect={props.systems.onSelect}
              loader={props.systems.loader}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
