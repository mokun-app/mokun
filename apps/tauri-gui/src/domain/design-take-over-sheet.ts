/**
 * What the take-over sheet of a copied page says and offers for a runtime
 * preview (`design-take-over.ts`): the one-line summary, the question when both
 * pages changed, the buttons and the per-element details. Pure: the sheet
 * component draws it, the Mac client mirrors it in `TakeOverSheetModel`.
 */

import { uiText } from "../i18n/ui-text.js";
import { plainElementLabel } from "./design-element-name.js";
import type {
  TakeOverAction,
  TakeOverChangeView,
  TakeOverPreviewView,
  TakeOverSide
} from "./design-take-over.js";

/** The side a conflict is decided for; the runtime takes the source's when nothing is said. */
export type TakeOverPick = "theirs" | "ours";
export type TakeOverPicks = Readonly<Record<string, TakeOverPick>>;

/** `takeOver` answers: the merge (`theirs`), the page as it is (`ours`), or both pages (`both`). */
export type TakeOverButtonId = "takeOver" | "theirs" | "ours" | "both" | "notNow";

export interface TakeOverButton {
  id: TakeOverButtonId;
  label: string;
  primary: boolean;
}

export interface TakeOverDetailRow {
  id: string;
  label: string;
  action: string;
  /** Who changed it; a conflict is decided with `TakeOverPicks`. */
  side: TakeOverSide;
  conflict: boolean;
  pick: TakeOverPick;
}

export interface TakeOverSheetModel {
  /** The dialog's name: the question when both pages changed. */
  title: string;
  summary: string[];
  note: string;
  buttons: TakeOverButton[];
  /** "Details per element"; empty when nothing differs. */
  details: TakeOverDetailRow[];
  /** More elements differ than the list shows. */
  truncated: boolean;
}

export const pickOf = (picks: TakeOverPicks, id: string): TakeOverPick => picks[id] ?? "theirs";

/** The conflicts' picks the user moved away from the source's version. */
export function picksChanged(preview: TakeOverPreviewView, picks: TakeOverPicks): boolean {
  return preview.changes.some(
    (change) => change.side === "both" && pickOf(picks, change.id) === "ours"
  );
}

/** One conflict decided the other way (or back). */
export function withPick(picks: TakeOverPicks, id: string, pick: TakeOverPick): TakeOverPicks {
  return { ...picks, [id]: pick };
}

const ACTION_KEYS = {
  changed: "designTakeOver.action.changed",
  added: "designTakeOver.action.added",
  removed: "designTakeOver.action.removed",
  reordered: "designTakeOver.action.reordered"
} as const satisfies Record<TakeOverAction, string>;

function elementLabel(change: TakeOverChangeView): string {
  if (change.tag === "style") {
    return uiText("designTakeOver.styleRule", { text: change.text ?? "" });
  }
  return plainElementLabel(change.text ? `${change.tag} · ${change.text}` : change.tag);
}

function summaryOf(preview: TakeOverPreviewView): string[] {
  const { theirs, ours, both } = preview.counts;
  if (preview.upToDate || theirs + ours + both === 0) return [uiText("designTakeOver.same")];
  const lines: string[] = [];
  if (both > 0) lines.push(uiText("designTakeOver.differs", { count: both }));
  if (preview.twoWay) lines.push(uiText("designTakeOver.twoWay"));
  if (theirs > 0) lines.push(uiText("designTakeOver.theirs", { count: theirs }));
  if (ours > 0) lines.push(uiText("designTakeOver.ours", { count: ours }));
  return lines;
}

function buttonsOf(
  preview: TakeOverPreviewView,
  from: string,
  picks: TakeOverPicks
): TakeOverButton[] {
  const notNow: TakeOverButton = {
    id: "notNow",
    label: uiText("designTakeOver.notNow"),
    primary: false
  };
  if (!preview.conflicts) {
    return [{ id: "takeOver", label: uiText("designTakeOver.takeOver"), primary: true }, notNow];
  }
  const decided = picksChanged(preview, picks);
  return [
    { id: "theirs", label: decided ? uiText("designTakeOver.myChoices") : from, primary: true },
    { id: "ours", label: uiText("designTakeOver.yours"), primary: false },
    { id: "both", label: uiText("designTakeOver.both"), primary: false },
    notNow
  ];
}

/** `from` is the source in the chip's words ("From your chat “Pitch”"): the button that keeps its version. */
export function takeOverSheetModel(
  preview: TakeOverPreviewView,
  from: string,
  picks: TakeOverPicks
): TakeOverSheetModel {
  return {
    title: uiText(preview.conflicts ? "designTakeOver.question" : "designTakeOver.title"),
    summary: summaryOf(preview),
    note: uiText("designTakeOver.note"),
    buttons: buttonsOf(preview, from, picks),
    details: preview.changes.map((change) => ({
      id: change.id,
      label: elementLabel(change),
      action: uiText(ACTION_KEYS[change.action]),
      side: change.side,
      conflict: change.side === "both",
      pick: pickOf(picks, change.id)
    })),
    truncated: preview.truncated
  };
}

/** The `takeOver` parameters a button sends; null for "Not now". */
export function takeOverParams(
  button: TakeOverButtonId,
  preview: TakeOverPreviewView,
  picks: TakeOverPicks,
  ref: string
): Record<string, unknown> | null {
  if (button === "notNow") return null;
  const choice = button === "takeOver" ? "theirs" : button;
  const resolutions =
    choice === "theirs"
      ? Object.fromEntries(
          preview.changes
            .filter((change) => change.side === "both")
            .map((change) => [change.id, pickOf(picks, change.id)])
        )
      : {};
  return {
    ref,
    choice,
    ...(Object.keys(resolutions).length > 0 ? { resolutions } : {}),
    ...(preview.modifiedAtMs !== undefined ? { expectedModifiedAtMs: preview.modifiedAtMs } : {})
  };
}
