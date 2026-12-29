/**
 * A page as a file, as plain menu entries: the preview bar's Export menu, a chat file's Share menu and
 * a recording's length. Pure, so the wording is tested once.
 */

import type { DesignExportFormat } from "../../domain/design-catalog.js";
import {
  DESIGN_VIDEO_DURATIONS,
  isVideoExport,
  type DesignVideoDuration,
  type DesignVideoExportFormat
} from "../../domain/design-export.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";

const EXPORT_ROWS: Record<DesignExportFormat, { label: string; icon: string }> = {
  pdf: { label: "PDF", icon: "file-text" },
  png: { label: uiText("design.menus.format.png"), icon: "image" },
  html: { label: uiText("design.menus.format.html"), icon: "file-html" },
  zip: { label: uiText("design.menus.format.zip"), icon: "package" },
  pptx: { label: uiText("design.menus.format.pptx"), icon: "note-pencil" },
  pptx_image: { label: uiText("design.menus.format.pptxImage"), icon: "images" },
  mp4: { label: uiText("design.menus.format.mp4"), icon: "video" },
  gif: { label: "GIF", icon: "images" },
  webm: { label: uiText("design.menus.format.webm"), icon: "video" },
  wav: { label: uiText("design.menus.format.wav"), icon: "speaker-high" }
};

/** What each format's file is for, under its name. */
function exportPurpose(format: DesignExportFormat): string {
  return uiText(`design.menus.formatFor.${format === "pptx_image" ? "pptxImage" : format}`);
}

/** A "Keep working in Mokun" row: its contract action's label and glyph. */
export function keepWorkingRow(
  id: "design.toChat" | "design.toCode" | "design.open",
  onSelect: () => void,
  disabled = false
): MenuEntry {
  const action = uiAction(id);
  return { kind: "item", id, label: action.label, icon: action.glyph, disabled, onSelect };
}

export interface DesignExportMenuInput {
  formats: readonly DesignExportFormat[];
  onExport: (format: DesignExportFormat) => void;
  /** An export is running: the formats wait for it. */
  exporting: boolean;
  /** Stops the export in flight; offered while one runs. */
  onCancel?: (() => void) | undefined;
}

/** One row per format, saying what the file is for; recordings under "Video". */
function formatEntries(input: DesignExportMenuInput): MenuEntry[] {
  const row = (format: DesignExportFormat): MenuEntry => ({
    kind: "item",
    id: `export:${format}`,
    label: EXPORT_ROWS[format].label,
    icon: EXPORT_ROWS[format].icon,
    tile: { subtitle: exportPurpose(format) },
    disabled: input.exporting,
    onSelect: () => input.onExport(format)
  });
  const stills = input.formats.filter((format) => !isVideoExport(format)).map(row);
  const videos = input.formats.filter(isVideoExport).map(row);
  return [
    ...stills,
    ...(videos.length > 0
      ? [
          ...(stills.length > 0 ? [{ kind: "separator" as const, id: "video-gap" }] : []),
          { kind: "header" as const, id: "video", label: uiText("design.menus.video") },
          ...videos
        ]
      : [])
  ];
}

/** "Cancel export" while one runs, above the rest of its menu. */
function cancelEntries(input: DesignExportMenuInput, more: boolean): MenuEntry[] {
  if (!input.exporting || !input.onCancel) return [];
  return [
    {
      kind: "item",
      id: "export-cancel",
      label: uiText("design.menus.cancelExport"),
      icon: "x",
      onSelect: input.onCancel
    },
    ...(more ? [{ kind: "separator" as const, id: "cancel-gap" }] : [])
  ];
}

/** The Design preview's Export menu: the page as a file, and nothing else. */
export function exportMenuEntries(input: DesignExportMenuInput): MenuEntry[] {
  const formats = formatEntries(input);
  return [...cancelEntries(input, formats.length > 0), ...formats];
}

/**
 * A chat file's Share menu: the runtime's formats under "Save as file", then "Keep working in Mokun".
 */
export function shareMenuEntries(
  input: DesignExportMenuInput & {
    /** "In a chat project…"; absent hides the row. */
    onToChat?: (() => void) | undefined;
    /** "Have it built as an app…"; absent hides the row. */
    onToCode?: (() => void) | undefined;
    /** "Open in Design": a chat page's way to keep working on it; absent hides the row. */
    onOpenInDesign?: (() => void) | undefined;
  }
): MenuEntry[] {
  const rows = formatEntries(input);
  const formats: MenuEntry[] =
    rows.length > 0
      ? [{ kind: "header", id: "export", label: uiText("design.menus.saveAsFile") }, ...rows]
      : [];
  const keepWorking: MenuEntry[] = [
    ...(input.onToChat ? [keepWorkingRow("design.toChat", input.onToChat)] : []),
    ...(input.onToCode ? [keepWorkingRow("design.toCode", input.onToCode)] : []),
    ...(input.onOpenInDesign ? [keepWorkingRow("design.open", input.onOpenInDesign)] : [])
  ];
  return [
    ...cancelEntries(input, formats.length > 0),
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
    ...DESIGN_VIDEO_DURATIONS.map((duration): MenuEntry => ({
      kind: "item",
      id: `duration:${duration}`,
      label:
        duration === "auto"
          ? uiText("design.menus.auto")
          : uiText("design.menus.seconds", { count: duration }),
      icon: duration === "auto" ? "sparkle" : "clock",
      onSelect: () => onPick(duration)
    }))
  ];
}
