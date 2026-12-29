/**
 * The Canvas header's controls as the `canvas.page` bar of
 * `contracts/ui-actions.json` says them (`ui/actions/ui-bars.ts`): which
 * buttons fit at this width, which fold into the head of "…", the primary
 * (Open in Design) and the overflow's order. The pane hands in what the
 * pinned file has; this decides nothing about the page, only about the bar.
 */

import { Fragment, type JSX, type ReactNode, type RefObject } from "react";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { resolveBar, type BarEntryId } from "../../ui/actions/ui-bars.js";
import { pageRoutes, type PageKind } from "../../ui/actions/ui-page-kinds.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { CANVAS_CHROME } from "./CanvasHeader.js";
import { canvasMenuEntries, type CanvasMenuInput } from "./canvas-menu-entries.js";
import { CanvasSelectButton } from "./CanvasActionButtons.js";
import { ProvenanceChip, type ProvenanceChipProps } from "./ProvenanceChip.js";
import type { CanvasBarButton, CanvasPageButtons } from "./use-canvas-html-page.js";

/** Select (Ask in chat) as the bar's element tool, and as its row in "…". */
export function canvasSelectTool(input: {
  mode: ThemeMode;
  picking: boolean;
  disabled: boolean;
  onToggle: () => void;
}): CanvasBarButton {
  const face = uiAction("element.select", input.picking);
  return {
    node: <CanvasSelectButton {...input} />,
    rows: [
      {
        kind: "item",
        id: "select",
        label: face.label,
        icon: face.glyph,
        disabled: input.disabled,
        onSelect: input.onToggle
      }
    ]
  };
}

/**
 * The bar's element tool: the page's Comment where it keeps comments, else Select where the chat can ask.
 * `waiting` (the runtime has not named the page's kind yet) holds the tool disabled instead of showing
 * the one that then changes.
 */
export function canvasElementTool(input: {
  comment: CanvasBarButton | null | undefined;
  ask: boolean;
  waiting: boolean;
  mode: ThemeMode;
  picking: boolean;
  disabled: boolean;
  onToggle: () => void;
}): CanvasBarButton | null {
  const disabled = input.disabled || input.waiting;
  return input.comment ?? (input.ask ? canvasSelectTool({ ...input, disabled }) : null);
}

/**
 * What the page's kind cannot do shows the way to where it can: one row per routed action
 * (`pageKinds` routes), the primary aside; each opens the one Open in Design dialog.
 */
export function canvasRouteRows(kind: PageKind | null, offer: () => void): MenuEntry[] {
  return pageRoutes(kind, ["design.open"]).map((id) => ({
    kind: "item",
    id: `route.${id}`,
    label: uiAction(id).label,
    icon: uiAction(id).glyph,
    onSelect: offer
  }));
}

export interface CanvasBarInput {
  mode: ThemeMode;
  /** The header's width; null until measured (read as wide). */
  width: number | null;
  /** The Preview / Source toggle, for a file that offers its text. */
  source: ReactNode | null;
  /** Where the page was copied from; null for a page that is no copy. */
  provenance: ProvenanceChipProps | null;
  /** The element tool (Comment, else Select); null where the page offers none. */
  element: CanvasBarButton | null;
  /** Device and Export; null where no page is shown. */
  tools: CanvasPageButtons | null;
  /** Opens the Open in Design dialog; null where the page cannot go to Design. */
  openInDesign: (() => void) | null;
  menu: Omit<CanvasMenuInput, "folded">;
}

export interface CanvasBarParts {
  leading: ReactNode;
  /** The buttons that fit, in the contract's order. */
  buttons: ReactNode;
  primary: ReactNode;
  /** The "…" menu: the folded buttons' rows, then the contract's overflow. */
  menu: MenuEntry[];
  /** Export folded away: its recording-length step opens at the header's edge. */
  foldedFollowUp: NonNullable<CanvasPageButtons["shareFollowUp"]> | null;
}

export function canvasBarParts(input: CanvasBarInput): CanvasBarParts {
  const { mode } = input;
  const buttons: Partial<Record<BarEntryId, CanvasBarButton>> = {
    ...(input.element ? { "element.select": input.element } : {}),
    ...(input.tools ? { device: input.tools.device } : {}),
    ...(input.tools?.share ? { "design.export": input.tools.share } : {})
  };
  const present: BarEntryId[] = [
    ...(input.source ? (["source"] as const) : []),
    ...(input.provenance ? (["provenance"] as const) : []),
    ...(buttons["design.export"] ? (["design.export"] as const) : []),
    ...(input.openInDesign ? (["design.open"] as const) : [])
  ];
  const layout = resolveBar("canvas.page", input.width, present);
  const shown = layout.visible.filter((id) => buttons[id]);
  const folded = layout.folded.flatMap((id) => buttons[id]?.rows ?? []);
  return {
    leading: (
      <>
        {input.source}
        {input.provenance ? <ProvenanceChip mode={mode} {...input.provenance} /> : null}
      </>
    ),
    buttons: shown.map((id) => <Fragment key={id}>{buttons[id]?.node}</Fragment>),
    primary: input.openInDesign ? (
      <CanvasOpenInDesignButton
        mode={mode}
        compact={layout.compactPrimary}
        onClick={input.openInDesign}
      />
    ) : null,
    menu: canvasMenuEntries({ ...input.menu, folded }),
    foldedFollowUp: layout.folded.includes("design.export")
      ? (input.tools?.shareFollowUp ?? null)
      : null
  };
}

/** The primary: Open in Design, without its words at narrow widths. */
function CanvasOpenInDesignButton(props: {
  mode: ThemeMode;
  compact: boolean;
  onClick: () => void;
}): JSX.Element {
  const action = uiAction("design.open");
  return (
    <Button
      mode={props.mode}
      size="compact"
      variant="primary"
      title={action.label}
      aria-label={action.label}
      onClick={props.onClick}
      style={{ marginInlineStart: 4 }}
    >
      <PhosphorGlyph id={action.glyph} size={iconSizes.caption} />
      {props.compact ? null : action.label}
    </Button>
  );
}

/** The recording-length step of an Export that folded into "…": it opens under the header's right edge. */
export function CanvasFoldedFollowUp(props: {
  mode: ThemeMode;
  followUp: NonNullable<CanvasPageButtons["shareFollowUp"]>;
  paneRef: RefObject<HTMLElement | null>;
}): JSX.Element | null {
  const box = props.paneRef.current?.getBoundingClientRect();
  if (!box) return null;
  return (
    <ContextMenu
      mode={props.mode}
      label={props.followUp.label}
      x={Math.max(box.left, box.right - 220)}
      y={box.top + CANVAS_CHROME.headerHeight}
      entries={props.followUp.entries}
      anchorRef={props.paneRef}
      initialFocus="first"
      onClose={props.followUp.onClose}
    />
  );
}
