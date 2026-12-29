/**
 * The shared toolbars' order, primary, overflow and fold rules
 * (`bars` in `contracts/ui-actions.json`; `ui-actions.test.ts` pins this
 * table to it). A bar asks `resolveBar` which of its buttons fit and renders
 * from the answer, never from an order of its own.
 */

import type { UiActionId } from "./ui-actions.js";

export type BarSlot =
  | "variant"
  | "drift"
  | "device"
  | "undo"
  | "notes"
  | "history"
  | "redo"
  | "addToLibrary"
  | "source"
  | "changes"
  | "review"
  | "provenance"
  | "zoom";

/** What a bar lists: an action of the table or a named slot. */
export type BarEntryId = UiActionId | BarSlot;

interface BarDefinition {
  /** The group before the page field; it never folds. */
  readonly start?: readonly BarEntryId[];
  readonly leading: readonly BarEntryId[];
  /** The `leading` entry drawn as a field that takes the free width. */
  readonly field?: BarEntryId;
  /** The mode switch, one segmented control; it never folds. */
  readonly modes?: readonly BarEntryId[];
  readonly buttons: readonly BarEntryId[];
  readonly primary: BarEntryId;
  readonly overflow: readonly BarEntryId[];
  readonly trailing: readonly BarEntryId[];
  readonly menus: Readonly<Record<string, readonly string[]>>;
  readonly optional: readonly BarEntryId[];
  /** The most buttons shown at once; past it the one that folds first by width goes into "…". */
  readonly maxVisible: number;
  readonly iconsBelow: number;
  /** Below this width the mode switch shows icons only. */
  readonly modesIconsBelow?: number;
  readonly compactBelow: number;
  /** From the entry that stays longest to the one that goes first. */
  readonly fold: ReadonlyArray<{ readonly id: BarEntryId; readonly below?: number }>;
  /** How a folded button reads in "…": one `row`, or its own choices as plain `rows`. */
  readonly foldForm?: Readonly<Partial<Record<BarEntryId, "row" | "rows">>>;
  /** A folded button whose choices move into another button's menu while that one shows. */
  readonly foldInto?: Readonly<Partial<Record<BarEntryId, BarEntryId>>>;
}

export const UI_BARS = {
  "design.preview": {
    start: ["undo", "redo"],
    leading: ["variant", "drift", "provenance"],
    field: "variant",
    modes: ["design.mode.edit", "design.mode.comment", "design.mode.operate"],
    buttons: ["device", "zoom", "design.present"],
    primary: "design.export",
    overflow: ["notes", "addToLibrary", "design.toChat", "design.toCode", "page.reload"],
    trailing: ["pane.fill", "design.panel"],
    menus: {
      variant: ["pages", "board", "blend"],
      export: ["file"]
    },
    optional: ["drift", "provenance", "notes", "addToLibrary", "device"],
    maxVisible: 3,
    iconsBelow: 840,
    modesIconsBelow: 960,
    compactBelow: 560,
    fold: [
      { id: "design.export" },
      { id: "zoom", below: 640 },
      { id: "design.present", below: 700 },
      { id: "device", below: 800 }
    ],
    foldInto: { device: "zoom" }
  },
  "canvas.page": {
    leading: ["source", "provenance"],
    buttons: ["element.select", "device", "design.export"],
    primary: "design.open",
    overflow: ["changes", "design.present", "design.compareWithApp", "review", "page.reload"],
    trailing: ["pane.fill"],
    menus: { share: ["file"] },
    optional: [
      "source",
      "provenance",
      "design.export",
      "design.open",
      "changes",
      "design.present",
      "design.compareWithApp",
      "review"
    ],
    maxVisible: 6,
    iconsBelow: 0,
    compactBelow: 560,
    fold: [
      { id: "design.open" },
      { id: "element.select", below: 380 },
      { id: "device", below: 420 },
      { id: "design.export", below: 460 }
    ],
    foldForm: { "element.select": "row", device: "rows", "design.export": "rows" }
  }
} as const satisfies Record<string, BarDefinition>;

export type UiBarId = keyof typeof UI_BARS;

export interface ResolvedBar {
  /** The buttons that fit, in bar order. */
  visible: BarEntryId[];
  /** The buttons that moved into the head of the "…" menu, in bar order. */
  folded: BarEntryId[];
  /** The buttons show no words. */
  iconsOnly: boolean;
  /** The mode switch shows no words. */
  modesIconsOnly: boolean;
  /** The primary and the leading menu show no words. */
  compactPrimary: boolean;
}

/**
 * Which of the bar's buttons are shown at `width` (null: not measured yet,
 * read as wide). `present` lists the optional entries this page has; the
 * others stay and wait.
 */
export function resolveBar(
  id: UiBarId,
  width: number | null,
  present: readonly BarEntryId[]
): ResolvedBar {
  const bar: BarDefinition = UI_BARS[id];
  const below = new Map(bar.fold.map((step) => [step.id, step.below]));
  const has = (entry: BarEntryId): boolean =>
    !bar.optional.includes(entry) || present.includes(entry);
  const folds = (entry: BarEntryId): boolean => {
    const limit = below.get(entry);
    return width !== null && limit !== undefined && width < limit;
  };
  const buttons = bar.buttons.filter(has);
  const fits = buttons.filter((entry) => !folds(entry));
  // The entries that fold first by width also yield the places past `maxVisible`.
  const yielded = new Set(
    [...fits]
      .sort((a, b) => (below.get(b) ?? 0) - (below.get(a) ?? 0))
      .slice(0, Math.max(0, fits.length - bar.maxVisible))
  );
  return {
    visible: fits.filter((entry) => !yielded.has(entry)),
    folded: buttons.filter((entry) => !fits.includes(entry) || yielded.has(entry)),
    iconsOnly: width !== null && width < bar.iconsBelow,
    modesIconsOnly:
      width !== null && bar.modesIconsBelow !== undefined && width < bar.modesIconsBelow,
    compactPrimary: width !== null && width < bar.compactBelow
  };
}

/** The folded buttons that head the "…" menu: those no shown button's menu took over. */
export function overflowFolded(id: UiBarId, layout: ResolvedBar): BarEntryId[] {
  const bar: BarDefinition = UI_BARS[id];
  return layout.folded.filter((entry) => {
    const host = bar.foldInto?.[entry];
    return !host || !layout.visible.includes(host);
  });
}

/** The "…" menu's own entries in the bar's order, those the page has. */
export function barOverflow(id: UiBarId, present: readonly BarEntryId[]): BarEntryId[] {
  const bar: BarDefinition = UI_BARS[id];
  return bar.overflow.filter((entry) => !bar.optional.includes(entry) || present.includes(entry));
}

/** One resolved layout as a key: two widths with the same buttons, words and folds draw alike. */
export function layoutKey(layout: ResolvedBar): string {
  return JSON.stringify(layout);
}

/**
 * The width to resolve a bar with a `field` at so the field keeps `fieldMin`. The fold widths are
 * fixed, but what sits beside the field is not (chips the page has, a status, the engine's text
 * widths), so each layout's beside-width (the bar's width minus the field's, by `layoutKey`) is
 * learned once drawn: the widest layout at or below `width` that leaves the field `fieldMin`
 * wins, and one not drawn yet is tried.
 */
export function widthForField(
  id: UiBarId,
  width: number,
  present: readonly BarEntryId[],
  besides: ReadonlyMap<string, number>,
  fieldMin: number
): number {
  const bar: BarDefinition = UI_BARS[id];
  const limits = [
    ...bar.fold.flatMap((step) => (step.below === undefined ? [] : [step.below])),
    bar.iconsBelow,
    bar.modesIconsBelow ?? 0,
    bar.compactBelow
  ].filter((limit) => limit > 0 && limit <= width);
  const steps = [width, ...[...new Set(limits)].sort((a, b) => b - a).map((limit) => limit - 1)];
  for (const step of steps) {
    const beside = besides.get(layoutKey(resolveBar(id, step, present)));
    if (beside === undefined || width - beside >= fieldMin) return step;
  }
  return steps[steps.length - 1]!;
}
