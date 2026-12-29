/**
 * The open design's preview bar, assembled from its hooks (`use-design-preview.tsx`):
 * which verbs and menus the shown page offers,
 * what waits while an earlier version is on screen or a run is going, and
 * the toggle of the page panel (`use-design-page-panel.tsx`). Present swaps in its strip. Every verb acts on the shown page (a linked file too);
 * while an earlier version is on screen the ones that would act on the
 * current page wait, with the reason.
 */

import type { Dispatch, JSX, SetStateAction } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import { shellBrowserExpandedSet } from "../application/app-shell-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { DesignDevice, DesignZoom } from "../domain/design-zoom.js";
import {
  designPageId,
  type DesignExportFormat,
  type DesignPreviewPage,
  type DesignPreviewUnit
} from "../domain/design-catalog.js";
import { driftBadge, type DriftUpdate } from "../domain/design-drift.js";
import { designUnitExports } from "../domain/design-export.js";
import { pageFieldFacts } from "../domain/design-page-field.js";
import type { DesignDeckSlide } from "../domain/design-presenter.js";
import type { DesignFrame } from "./use-design-frame.js";
import { DesignPresentBar } from "../features/design/DesignPresentBar.js";
import {
  DesignPreviewBar,
  type DesignPreviewBarProps
} from "../features/design/DesignPreviewBar.js";
import {
  designPageName,
  exportMenuEntries,
  overflowEntryMap,
  presentMenuEntries,
  variantButtonText,
  variantMenuEntries,
  zoomButtonText,
  zoomMenuEntries
} from "../features/design/design-preview-menus.js";
import { deviceChoiceApplies } from "../domain/design-zoom.js";
import { designBarLock } from "../domain/design-bar-gate.js";
import { useBlendConfirm } from "./use-design-blend-confirm.js";
import { useDesignExportChoice } from "../features/design/use-design-export-choice.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { designHistoryBanner } from "./design-preview-panels.js";
import type { DesignPagePanel } from "./use-design-page-panel.js";
import type { DesignComments } from "./use-design-comments.js";
import type { DesignEdit } from "./use-design-edit.js";
import type { DesignPresent } from "./use-design-present.js";
import { designBlockedReason } from "./use-design-live-views.js";
import type { DesignDirectEdit } from "./use-design-direct-edit.js";
import { historyBarButtons, type DesignPageHistory } from "./use-design-page-history.js";
import { useVideoExportLine } from "./use-design-export.js";
import type { DesignPreviewActions } from "./use-design-preview-actions.js";
import type { DesignPageTarget } from "./use-design-preview-actions.js";
import type { DesignPreviews } from "./use-design-previews.js";
import type { DesignSelect } from "./use-design-select.js";
import type { DesignVersions } from "./use-design-versions.js";
import { uiText } from "../i18n/ui-text.js";
import { useProvenanceChip } from "./provenance-context.js";

export interface DesignPreviewBarInput {
  theme: ThemeMode;
  project: ChatProjectSummary;
  selected: DesignPreviewPage | null;
  previews: DesignPreviews;
  device: DesignDevice;
  /** The canvas zoom and the scale the page is drawn at. */
  zoom: { zoom: DesignZoom; effectiveScale?: number | undefined };
  setDevice: (device: DesignDevice) => void;
  setZoom: (zoom: DesignZoom) => void;
  browserExpanded: boolean;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  working: boolean;
  workingLine: string | null;
  tabError: string | null;
  dismissTabError: () => void;
  /** The page on screen (the pick, or the file a link led to): what actions act on. */
  shownTarget: DesignPageTarget | null;
  /** The shown page's frame: the reload, a deck's slide and a film's time for the page field. */
  frame: Pick<DesignFrame, "reload" | "deck" | "deckGo" | "motion">;
  select: DesignSelect;
  comments: DesignComments;
  versions: DesignVersions;
  actions: DesignPreviewActions;
  /** Undo / redo of the shown page: entries of the overflow, and the failure of a step. */
  history: DesignPageHistory;
  /** The failure of the last direct-manipulation gesture. */
  direct: Pick<DesignDirectEdit, "error" | "dismissError">;
  handoff: {
    toChat: (() => void) | null;
    toCode: (() => void) | null;
    dialog: JSX.Element | null;
  };
  /** The deck's speaker-notes toggle (null: the page is no deck) and the failure of its last write. */
  notes: {
    toggle: { shown: boolean; onToggle: () => void } | null;
    error: { text: string | null; dismiss: () => void };
    /** The deck's slides as read: the page field names the shown one. */
    slides: readonly DesignDeckSlide[];
  };
  /** The page panel: the bar's toggle opens it. */
  panel: DesignPagePanel;
  /** The edit session: its failure shows in the bar. */
  edits: DesignEdit;
  present: DesignPresent;
  /** The model is streaming a page write: the verbs that act on the page wait for it. */
  drafting: boolean;
  openBoard: () => void;
}

export function designPreviewBarNode(input: DesignPreviewBarInput): JSX.Element {
  return <DesignPreviewBarHost {...input} />;
}

/** What Present's strip can do: step, end, and (for a deck page) switch the presenter view. */
function presentStripActions(present: DesignPresent): {
  onStep: DesignPresent["step"];
  onExit: () => void;
  presenter?: { on: boolean; onToggle: () => void };
} {
  return {
    onStep: present.step,
    onExit: present.stop,
    ...(present.presenterAvailable
      ? {
          presenter: {
            on: present.presenter,
            onToggle: () => present.setPresenter(!present.presenter)
          }
        }
      : {})
  };
}

/** "Update pages" on a page with changed styles: a restyle of the shown page's design; waits while a run goes or an earlier version is shown. */
function restyle(input: DesignPreviewBarInput): DriftUpdate | null {
  const { selected, shownTarget } = input;
  if (!selected?.drift || !shownTarget) return null;
  const changed = selected.drift;
  return {
    onClick: () => input.actions.request("restyle", shownTarget, undefined, { changed }),
    disabled:
      input.working || designBlockedReason(input.versions.shown !== null, input.drafting) !== null
  };
}

/** "Variant ▾": the shown page's name and the menu of designs, pages, the board and "Combine with…". */
function variantBarProp(
  input: DesignPreviewBarInput,
  blend: (pageId: string) => void
): DesignPreviewBarProps["variant"] {
  const { selected, previews, shownTarget } = input;
  if (!selected) return null;
  const facts = pageFieldFacts({
    label: variantButtonText(previews.units, previews.selectedPageId) ?? designPageName(selected),
    deck: input.frame.deck,
    slides: input.notes.slides,
    motion: input.frame.motion
  });
  return {
    text: facts.title,
    trail: facts.trail,
    onStep: (direction) => input.frame.deckGo({ command: direction < 0 ? "prev" : "next" }),
    ...(selected.drift ? { outdated: driftBadge(selected.drift, restyle(input)) } : {}),
    entries: variantMenuEntries({
      units: previews.units,
      selectedPageId: previews.selectedPageId,
      onSelect: previews.selectPage,
      onBoard: input.openBoard,
      onBlend: shownTarget ? blend : undefined,
      busy: input.working
    })
  };
}

/** The bar's fill-the-window toggle over the shell's `browserExpanded`. */
function fillToggle(input: DesignPreviewBarInput): { expanded: boolean; onToggle: () => void } {
  return {
    expanded: input.browserExpanded,
    onToggle: () => input.setShell((prev) => shellBrowserExpandedSet(prev, !prev.browserExpanded))
  };
}

export function barNotice(
  actions: DesignPreviewActions,
  select: DesignSelect,
  edits: Pick<DesignEdit, "error" | "dismissError">
): { text: string; onDismiss: () => void } | null {
  if (edits.error) return { text: edits.error, onDismiss: edits.dismissError };
  if (actions.notice) return { text: actions.notice, onDismiss: actions.dismissNotice };
  if (select.notice) return { text: select.notice, onDismiss: select.dismissNotice };
  if (!select.refusal) return null;
  const text = uiText(
    select.refusal === "frame" ? "app.design.pickRefusedFrame" : "app.design.pickRefusedShadow"
  );
  return { text, onDismiss: select.dismissRefusal };
}

/** The view in the bar: why it waits, the device control and the zoom of the shown page. */
function viewProps(
  input: DesignPreviewBarInput,
  unit: DesignPreviewUnit | undefined
): Pick<DesignPreviewBarProps, "lockReason" | "device" | "zoom"> {
  const { selected, project } = input;
  const lockReason = designBarLock(selected !== null);
  if (!selected) return { lockReason, device: null, zoom: null };
  const medium = selected.medium ?? project.design?.outputType;
  return {
    lockReason,
    device: {
      value: input.device,
      onChange: input.setDevice,
      applies: deviceChoiceApplies(medium, unit?.kind, input.device)
    },
    zoom: {
      text: zoomButtonText(input.zoom.zoom, input.zoom.effectiveScale),
      entries: zoomMenuEntries({ zoom: input.zoom.zoom, onZoom: input.setZoom })
    }
  };
}

/** Export's formats for the shown page; null before there is one. */
function exportMenuProp(
  input: DesignPreviewBarInput,
  unit: DesignPreviewUnit | undefined,
  blocked: string | null,
  onExport: (format: DesignExportFormat) => void
): DesignPreviewBarProps["exportMenu"] {
  const { selected, shownTarget, actions } = input;
  if (!selected || !unit || !shownTarget) return null;
  return {
    busy: actions.exporting !== null,
    disabledReason: blocked,
    entries: exportMenuEntries({
      formats: designUnitExports(unit),
      exporting: actions.exporting !== null,
      onCancel: actions.cancelExport,
      onExport
    })
  };
}

function DesignPreviewBarHost(input: DesignPreviewBarInput): JSX.Element {
  const { theme, project, selected, previews, select, versions, actions } = input;
  const blocked = designBlockedReason(versions.shown !== null, input.drafting);
  const provenance = useProvenanceChip({
    lineage: selected?.lineage,
    facts: selected?.lineageFacts,
    sessionId: selected?.sessionId,
    ref: selected?.ref,
    openPage: selected
      ? (ref) => previews.selectPage(designPageId({ sessionId: selected.sessionId, ref }))
      : undefined
  });
  const recordingLine = useVideoExportLine(actions.exporting);
  const exportChoice = useDesignExportChoice((format, duration) => {
    if (input.shownTarget) actions.exportPage(input.shownTarget, format, duration);
  });
  const units = previews.units;
  const unit = selected
    ? units.find((entry) =>
        entry.pages.some((page) => designPageId(page) === designPageId(selected))
      )
    : undefined;

  const blend = useBlendConfirm({ ...input, selected });

  if (input.present.presenting && selected) {
    const order = units.flatMap((entry) => entry.pages);
    return (
      <DesignPresentBar
        mode={theme}
        title={designPageName(selected)}
        position={
          input.present.scope === "page"
            ? 1
            : order.findIndex((page) => designPageId(page) === designPageId(selected)) + 1
        }
        count={input.present.scope === "page" ? 1 : order.length}
        {...presentStripActions(input.present)}
      />
    );
  }

  const target = input.shownTarget;
  const several = units.reduce((sum, entry) => sum + entry.pages.length, 0) > 1;
  const barError = firstFailure([
    { text: actions.error, onDismiss: actions.dismissError },
    { text: input.tabError, onDismiss: input.dismissTabError },
    { text: versions.error, onDismiss: versions.dismissError },
    { text: input.history.error, onDismiss: input.history.dismissError },
    { text: input.direct.error, onDismiss: input.direct.dismissError },
    { text: input.notes.error.text, onDismiss: input.notes.error.dismiss }
  ]);

  return (
    <DesignPreviewBar
      mode={theme}
      variant={variantBarProp(input, blend.choose)}
      provenance={provenance}
      {...viewProps(input, unit)}
      pageMode={{ value: select.mode, onChange: select.setMode }}
      {...historyBarButtons(input.history, selected !== null, input.working)}
      present={
        selected
          ? {
              onClick: () => input.present.start("all"),
              disabledReason: blocked,
              ...(several
                ? { menu: presentMenuEntries((scope) => input.present.start(scope)) }
                : {})
            }
          : null
      }
      exportMenu={exportMenuProp(input, unit, blocked, exportChoice.choose)}
      overflow={overflowEntryMap({
        blocked,
        addingToLibrary: actions.addingToLibrary,
        reload: selected ? input.frame.reload : undefined,
        toChat: input.handoff.toChat ?? undefined,
        toCode: input.handoff.toCode ?? undefined,
        handOffLocked: blocked !== null,
        addToLibrary:
          target && project.design?.outputType === "design_system"
            ? () => actions.addToLibrary(target)
            : undefined
      })}
      notes={input.notes.toggle}
      fill={fillToggle(input)}
      panel={{ shown: input.panel.shown, onToggle: input.panel.toggle }}
      error={barError ?? null}
      notice={barNotice(actions, select, input.edits)}
      exportProgress={
        actions.exporting
          ? {
              text: recordingLine ?? uiText("design.bar.exporting"),
              onCancel: actions.cancelExport
            }
          : null
      }
      working={input.workingLine}
      exportFollowUp={exportChoice.followUp}
      onViewNewest={previews.newerAvailable ? previews.followNewest : null}
      banner={designHistoryBanner(theme, versions)}
      dialog={
        <>
          {input.handoff.dialog}
          {blend.dialog}
        </>
      }
    />
  );
}

/** The first failure of this page's actions, the tab or its versions; dismissing it shows the next. */
function firstFailure(
  entries: ReadonlyArray<{ text: string | null; onDismiss: () => void }>
): { text: string; onDismiss: () => void } | undefined {
  return entries.find((entry): entry is { text: string; onDismiss: () => void } =>
    Boolean(entry.text)
  );
}
