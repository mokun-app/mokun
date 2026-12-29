/**
 * The Design preview bar's menus as plain entries: "Variant ▾" (designs and their pages in one list, plus the
 * board), the device and zoom choices, Export (the formats the runtime offers for the shown design)
 * and the "…" overflow in plain words. Pure, so the bar only lays out and the wording is tested once.
 */

import { designPageId, type DesignPreviewUnit } from "../../domain/design-catalog.js";
import {
  ZOOM_STEPS,
  zoomLabel,
  type DesignDevice,
  type DesignZoom
} from "../../domain/design-zoom.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { keepWorkingRow } from "./design-export-menus.js";

export {
  exportMenuEntries,
  shareMenuEntries,
  videoDurationEntries,
  type DesignExportMenuInput
} from "./design-export-menus.js";

const fileName = (ref: string): string => ref.split("/").pop() ?? ref;

/** A design's name in the menu: its folder's last segment. */
export const designUnitName = (unit: Pick<DesignPreviewUnit, "unit">): string =>
  fileName(unit.unit);

/** A page's name: its own `<title>`, else its file name. */
export const designPageName = (page: { title?: string; ref: string }): string =>
  page.title ?? fileName(page.ref);

/** The bar's "Variant" button text: the shown page's name. */
export function variantButtonText(
  units: readonly DesignPreviewUnit[],
  selectedPageId: string | null
): string | null {
  for (const unit of units) {
    const page = unit.pages.find((entry) => designPageId(entry) === selectedPageId);
    if (page) return designPageName(page);
  }
  return null;
}

/** "Combine with…": the shown page combined with another one into a new variant. */
export function blendMenuEntries(input: {
  units: readonly DesignPreviewUnit[];
  selectedPageId: string | null;
  busy: boolean;
  onBlend: (pageId: string) => void;
}): MenuEntry[] {
  const others = input.units
    .flatMap((unit) => unit.pages)
    .filter((page) => designPageId(page) !== input.selectedPageId);
  if (!input.selectedPageId || others.length === 0) return [];
  return [
    { kind: "separator", id: "blend" },
    { kind: "header", id: "blend:header", label: uiText("design.menus.blendWith") },
    ...others.map((page): MenuEntry => ({
      kind: "item",
      id: `blend:${designPageId(page)}`,
      label: designPageName(page),
      disabled: input.busy,
      onSelect: () => input.onBlend(designPageId(page))
    }))
  ];
}

/** Every design and its pages (one header per design when there are several), then the board and Blend. */
export function variantMenuEntries(input: {
  units: readonly DesignPreviewUnit[];
  selectedPageId: string | null;
  onSelect: (pageId: string) => void;
  /** The board of all pages; absent hides the row. */
  onBoard?: (() => void) | undefined;
  /** Blend the shown page with another; absent hides the rows. */
  onBlend?: ((pageId: string) => void) | undefined;
  /** A run is going: Blend (a new run) waits. */
  busy?: boolean | undefined;
}): MenuEntry[] {
  const several = input.units.length > 1;
  const rows: MenuEntry[] = input.units.flatMap((unit): MenuEntry[] => [
    ...(several
      ? [
          {
            kind: "header" as const,
            id: `unit:${unit.sessionId}/${unit.unit}`,
            label: designUnitName(unit)
          }
        ]
      : []),
    ...unit.pages.map((page): MenuEntry => ({
      kind: "item",
      id: `page:${designPageId(page)}`,
      label: designPageName(page),
      icon: designPageId(page) === input.selectedPageId ? "check" : undefined,
      hint: page.drift ? uiText("design.drift.badge") : undefined,
      onSelect: () => input.onSelect(designPageId(page))
    }))
  ]);
  const pageCount = input.units.reduce((sum, unit) => sum + unit.pages.length, 0);
  if (pageCount < 2) return rows;
  return [
    ...rows,
    ...(input.onBoard
      ? [
          { kind: "separator" as const, id: "board" },
          {
            kind: "item" as const,
            id: "board",
            label: uiText("design.menus.openBoard"),
            icon: "squares-four",
            onSelect: input.onBoard
          }
        ]
      : []),
    ...(input.onBlend
      ? blendMenuEntries({
          units: input.units,
          selectedPageId: input.selectedPageId,
          busy: input.busy === true,
          onBlend: input.onBlend
        })
      : [])
  ];
}

export const DESIGN_DEVICES: ReadonlyArray<{
  value: DesignDevice;
  label: string;
  glyph: string;
}> = [
  { value: "fit", label: uiText("design.menus.device.fit"), glyph: "grid-corners" },
  { value: "phone", label: uiText("design.menus.device.phone"), glyph: "device-mobile" },
  { value: "tablet", label: uiText("design.menus.device.tablet"), glyph: "device-tablet" },
  { value: "desktop", label: uiText("design.menus.device.desktop"), glyph: "desktop" }
];

/**
 * The device button's text: "Fit" for the default, else the device; with a
 * drawn scale, how large the page is drawn ("Fit · 64 %").
 */
export function deviceButtonText(device: DesignDevice, drawnScale?: number): string {
  const name =
    device === "fit"
      ? uiText("design.menus.fit")
      : (DESIGN_DEVICES.find((d) => d.value === device)?.label ?? uiText("design.menus.fit"));
  return drawnScale && drawnScale > 0 ? `${name} · ${zoomLabel(drawnScale)}` : name;
}

/** The canvas zoom and where a pick goes. */
export interface DesignZoomChoice {
  zoom: DesignZoom;
  onZoom: (zoom: DesignZoom) => void;
}

/** "Zoom" and its choices, the current one checked. */
export function zoomMenuEntries(zoom: DesignZoomChoice): MenuEntry[] {
  const choices: DesignZoom[] = ["fit", ...ZOOM_STEPS];
  const isCurrent = (choice: DesignZoom): boolean =>
    choice === "fit"
      ? zoom.zoom === "fit"
      : zoom.zoom !== "fit" && Math.abs(zoom.zoom - choice) < 0.001;
  return [
    { kind: "header", id: "zoom", label: uiText("design.menus.zoom") },
    ...choices.map((choice): MenuEntry => ({
      kind: "item",
      id: `zoom:${choice}`,
      label: choice === "fit" ? uiText("design.menus.zoomFit") : zoomLabel(choice),
      icon: isCurrent(choice) ? "check" : undefined,
      onSelect: () => zoom.onZoom(choice)
    }))
  ];
}

/** The zoom button's text: "Fit · 64%" while fitting, else the percentage. */
export function zoomButtonText(zoom: DesignZoom, drawnScale?: number): string {
  return zoom === "fit" ? deviceButtonText("fit", drawnScale) : zoomLabel(drawnScale ?? zoom);
}

/** The devices (the shown one checked), with the zoom under them where one menu holds both. */
export function deviceMenuEntries(
  device: DesignDevice,
  onDevice: (device: DesignDevice) => void,
  zoom?: DesignZoomChoice
): MenuEntry[] {
  const devices: MenuEntry[] = DESIGN_DEVICES.map((entry) => ({
    kind: "item",
    id: `device:${entry.value}`,
    label: entry.label,
    icon: entry.value === device ? "check" : entry.glyph,
    onSelect: () => onDevice(entry.value)
  }));
  if (!zoom) return devices;
  return [...devices, { kind: "separator", id: "zoom-gap" }, ...zoomMenuEntries(zoom)];
}

/** Present: the shown page alone, or every variant of the design. */
export function presentMenuEntries(onPresent: (scope: "page" | "all") => void): MenuEntry[] {
  return [
    {
      kind: "item",
      id: "present-page",
      label: uiText("design.menus.presentPage"),
      icon: "play",
      onSelect: () => onPresent("page")
    },
    {
      kind: "item",
      id: "present-all",
      label: uiText("design.menus.presentAll"),
      icon: "squares-four",
      onSelect: () => onPresent("all")
    }
  ];
}

/** The Mokun jobs on the shown page: a run each, so they wait while one is going or an earlier version is shown. */
export interface DesignJobActions {
  /** A run is going: jobs that start another one wait. */
  busy: boolean;
  /** Why the actions on the page wait (an earlier version is shown); null: they do not. */
  blocked?: string | null | undefined;
  improve?: (() => void) | undefined;
}

export interface DesignJob {
  id: "improve";
  label: string;
  glyph: string;
  disabled: boolean;
  run: () => void;
}

/** The jobs on offer; one list for the chips above the design chat and the Canvas's menu. */
export function designJobs(actions: DesignJobActions): DesignJob[] {
  if (!actions.improve) return [];
  return [
    {
      id: "improve",
      label: uiText("design.menus.overflow.improve"),
      glyph: "sparkle",
      disabled: actions.busy || Boolean(actions.blocked),
      run: actions.improve
    }
  ];
}

/** The jobs as menu rows, led by the reason they wait (the Canvas's More menu). */
export function jobMenuEntries(actions: DesignJobActions): MenuEntry[] {
  const jobs = designJobs(actions);
  if (jobs.length === 0) return [];
  return [
    ...(actions.blocked
      ? [{ kind: "header" as const, id: "blocked", label: actions.blocked, note: true }]
      : []),
    ...jobs.map((job): MenuEntry => ({
      kind: "item",
      id: job.id,
      label: job.label,
      icon: job.glyph,
      disabled: job.disabled,
      onSelect: job.run
    }))
  ];
}

/** The overflow's actions; an absent one is not offered for this design. */
export interface DesignOverflowActions {
  /** Why the actions on the page wait (an earlier version is shown); null: they do not. */
  blocked?: string | null | undefined;
  /** The page is on its way into the library. */
  addingToLibrary?: boolean | undefined;
  reload?: (() => void) | undefined;
  history?: (() => void) | undefined;
  addToLibrary?: (() => void) | undefined;
  /** "In a chat project…" and "Have it built as an app…"; absent hides the row. */
  toChat?: (() => void) | undefined;
  toCode?: (() => void) | undefined;
  /** There is no design to hand over yet. */
  handOffLocked?: boolean | undefined;
}

/** The overflow's rows by contract id; an action the design does not offer has none. */
export function overflowEntryMap(
  actions: DesignOverflowActions
): Partial<
  Record<"history" | "addToLibrary" | "design.toChat" | "design.toCode" | "page.reload", MenuEntry>
> {
  const reload = uiAction("page.reload");
  const row = (
    id: string,
    label: string,
    icon: string,
    run: (() => void) | undefined,
    disabled = false
  ): MenuEntry | undefined =>
    run ? { kind: "item", id, label, icon, disabled, onSelect: run } : undefined;
  const rows = {
    history: row(
      "history",
      uiText("design.menus.overflow.history"),
      "clock-counter-clockwise",
      actions.history
    ),
    addToLibrary: row(
      "add-to-library",
      uiText("design.menus.overflow.addToLibrary"),
      "folder-plus",
      actions.addToLibrary,
      Boolean(actions.blocked) || (actions.addingToLibrary ?? false)
    ),
    "design.toChat": actions.toChat
      ? keepWorkingRow("design.toChat", actions.toChat, actions.handOffLocked)
      : undefined,
    "design.toCode": actions.toCode
      ? keepWorkingRow("design.toCode", actions.toCode, actions.handOffLocked)
      : undefined,
    "page.reload": row("reload", reload.label, reload.glyph, actions.reload)
  };
  return Object.fromEntries(Object.entries(rows).filter(([, entry]) => entry));
}

/** The rows as one list (History, the library, Reload) for a menu without a bar contract: the Canvas's More. */
export function overflowMenuEntries(actions: DesignOverflowActions): MenuEntry[] {
  return Object.values(overflowEntryMap(actions)).filter(
    (entry): entry is MenuEntry => entry !== undefined
  );
}
