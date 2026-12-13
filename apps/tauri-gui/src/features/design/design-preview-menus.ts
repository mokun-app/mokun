/**
 * The Design preview bar's menus as plain entries: "Variant ▾" (designs and their pages in one list, plus the
 * board), the device menu ("Fit ▾"), Share (the formats the runtime offers
 * for the shown design, then the ways to keep working on it) and the "…" overflow in plain
 * words. Pure, so the bar only lays out and the wording is tested once.
 */

import {
  designPageId,
  type DesignExportFormat,
  type DesignPreviewUnit
} from "../../domain/design-catalog.js";
import {
  ZOOM_STEPS,
  zoomLabel,
  type DesignDevice,
  type DesignZoom
} from "../../domain/design-zoom.js";
import {
  DESIGN_VIDEO_DURATIONS,
  isVideoExport,
  type DesignVideoDuration,
  type DesignVideoExportFormat
} from "../../domain/design-export.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";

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

/** "Blend with …": the shown page combined with another one into a new variant. */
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
    ...others.map(
      (page): MenuEntry => ({
        kind: "item",
        id: `blend:${designPageId(page)}`,
        label: designPageName(page),
        disabled: input.busy,
        onSelect: () => input.onBlend(designPageId(page))
      })
    )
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
    ...unit.pages.map(
      (page): MenuEntry => ({
        kind: "item",
        id: `page:${designPageId(page)}`,
        label: designPageName(page),
        icon: designPageId(page) === input.selectedPageId ? "check" : undefined,
        hint: page.drift ? uiText("design.drift.badge") : undefined,
        onSelect: () => input.onSelect(designPageId(page))
      })
    )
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

/** The canvas zoom in the device menu. */
export interface DesignZoomChoice {
  zoom: DesignZoom;
  onZoom: (zoom: DesignZoom) => void;
}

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
  const choices: DesignZoom[] = ["fit", ...ZOOM_STEPS];
  const isCurrent = (choice: DesignZoom): boolean =>
    choice === "fit"
      ? zoom.zoom === "fit"
      : zoom.zoom !== "fit" && Math.abs(zoom.zoom - choice) < 0.001;
  return [
    ...devices,
    { kind: "separator", id: "zoom-gap" },
    { kind: "header", id: "zoom", label: uiText("design.menus.zoom") },
    ...choices.map(
      (choice): MenuEntry => ({
        kind: "item",
        id: `zoom:${choice}`,
        label: choice === "fit" ? uiText("design.menus.zoomFit") : zoomLabel(choice),
        icon: isCurrent(choice) ? "check" : undefined,
        onSelect: () => zoom.onZoom(choice)
      })
    )
  ];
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

const EXPORT_ROWS: Record<DesignExportFormat, { label: string; icon: string }> = {
  pdf: { label: "PDF", icon: "file-text" },
  png: { label: uiText("design.menus.format.png"), icon: "image" },
  html: { label: uiText("design.menus.format.html"), icon: "file-html" },
  zip: { label: uiText("design.menus.format.zip"), icon: "package" },
  pptx: { label: uiText("design.menus.format.pptx"), icon: "note-pencil" },
  pptx_image: { label: uiText("design.menus.format.pptxImage"), icon: "images" },
  mp4: { label: uiText("design.menus.format.mp4"), icon: "video" },
  gif: { label: "GIF", icon: "images" },
  webm: { label: uiText("design.menus.format.webm"), icon: "video" }
};

/** A "Keep working in Mokun" row: its contract action's label and glyph. */
function keepWorkingRow(
  id: "design.toChat" | "design.toCode" | "design.open",
  onSelect: () => void
): MenuEntry {
  const action = uiAction(id);
  return { kind: "item", id, label: action.label, icon: action.glyph, onSelect };
}

/**
 * Share: the formats the runtime offers for this design under "Save as file"
 * (stills, then recordings under "Video", each asking for its length next),
 * then "Keep working in Mokun": a chat project, or have it built as an app.
 */
export function shareMenuEntries(input: {
  formats: readonly DesignExportFormat[];
  onExport: (format: DesignExportFormat) => void;
  /** An export is running: the formats wait for it. */
  exporting: boolean;
  /** Stops the export in flight; offered while one runs. */
  onCancel?: (() => void) | undefined;
  /** "In a chat project…"; absent hides the row. */
  onToChat?: (() => void) | undefined;
  /** "Have it built as an app…"; absent hides the row. */
  onToCode?: (() => void) | undefined;
  /** "Open in Design": a chat page's way to keep working on it; absent hides the row. */
  onOpenInDesign?: (() => void) | undefined;
}): MenuEntry[] {
  const row = (format: DesignExportFormat): MenuEntry => ({
    kind: "item",
    id: `export:${format}`,
    label: EXPORT_ROWS[format].label,
    icon: EXPORT_ROWS[format].icon,
    disabled: input.exporting,
    onSelect: () => input.onExport(format)
  });
  const stills = input.formats.filter((format) => !isVideoExport(format)).map(row);
  const videos = input.formats.filter(isVideoExport).map(row);
  const formats: MenuEntry[] = [
    ...(stills.length + videos.length > 0
      ? [{ kind: "header" as const, id: "export", label: uiText("design.menus.saveAsFile") }]
      : []),
    ...stills,
    ...(videos.length > 0
      ? [
          ...(stills.length > 0 ? [{ kind: "separator" as const, id: "video-gap" }] : []),
          { kind: "header" as const, id: "video", label: uiText("design.menus.video") },
          ...videos
        ]
      : [])
  ];
  const keepWorking: MenuEntry[] = [
    ...(input.onToChat ? [keepWorkingRow("design.toChat", input.onToChat)] : []),
    ...(input.onToCode ? [keepWorkingRow("design.toCode", input.onToCode)] : []),
    ...(input.onOpenInDesign ? [keepWorkingRow("design.open", input.onOpenInDesign)] : [])
  ];
  return [
    ...(input.exporting && input.onCancel
      ? [
          {
            kind: "item" as const,
            id: "export-cancel",
            label: uiText("design.menus.cancelExport"),
            icon: "x",
            onSelect: input.onCancel
          },
          ...(formats.length > 0 ? [{ kind: "separator" as const, id: "cancel-gap" }] : [])
        ]
      : []),
    ...formats,
    ...(keepWorking.length > 0
      ? [
          ...(formats.length > 0 ? [{ kind: "separator" as const, id: "keep-gap" }] : []),
          { kind: "header" as const, id: "keep", label: uiText("design.menus.keepWorking") },
          ...keepWorking
        ]
      : [])
  ];
}

/** A recording's length, asked after its format: Auto (the page's own length) or seconds. */
export function videoDurationEntries(
  format: DesignVideoExportFormat,
  onPick: (duration: DesignVideoDuration) => void
): MenuEntry[] {
  return [
    {
      kind: "header",
      id: "duration",
      label: uiText("design.menus.length", { format: EXPORT_ROWS[format].label })
    },
    ...DESIGN_VIDEO_DURATIONS.map(
      (duration): MenuEntry => ({
        kind: "item",
        id: `duration:${duration}`,
        label:
          duration === "auto"
            ? uiText("design.menus.auto")
            : uiText("design.menus.seconds", { count: duration }),
        icon: duration === "auto" ? "sparkle" : "clock",
        onSelect: () => onPick(duration)
      })
    )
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
    ...jobs.map(
      (job): MenuEntry => ({
        kind: "item",
        id: job.id,
        label: job.label,
        icon: job.glyph,
        disabled: job.disabled,
        onSelect: job.run
      })
    )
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
}

/** The overflow's rows by contract id; an action the design does not offer has none. */
export function overflowEntryMap(
  actions: DesignOverflowActions
): Partial<Record<"history" | "addToLibrary" | "page.reload", MenuEntry>> {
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
