/**
 * What the comment sidebar and the comment card say about a pin, derived only
 * from data the client already holds: the pin's own fields (`resolved`,
 * `sentAt`) and whether a chat run is in flight. Nothing is stored here.
 */

import type { DesignPin } from "../../domain/design-catalog.js";
import type { DesignFilmMark } from "../../domain/design-motion.js";

/** The chip of a pin: not sent yet, sent, Mokun on it right now, or done. */
export type PinStatus = "note" | "sent" | "working" | "queued" | "resolved";

/**
 * A chat run is in flight: the pins of the newest send are its work. Older
 * sends were answered by earlier runs, so they stay "sent".
 */
export function workingPinIds(
  pins: readonly DesignPin[],
  working: boolean,
  queued: ReadonlySet<string> = new Set()
): ReadonlySet<string> {
  if (!working) return new Set();
  const open = pins.filter((pin) => !pin.resolved && pin.sentAt && !queued.has(pin.id));
  const newest = open.reduce((latest, pin) => (pin.sentAt! > latest ? pin.sentAt! : latest), "");
  return new Set(open.filter((pin) => pin.sentAt === newest).map((pin) => pin.id));
}

export function pinStatus(
  pin: DesignPin,
  workingIds: ReadonlySet<string>,
  queued: ReadonlySet<string> = new Set()
): PinStatus {
  if (pin.resolved) return "resolved";
  if (!pin.sentAt) return "note";
  if (queued.has(pin.id)) return "queued";
  return workingIds.has(pin.id) ? "working" : "sent";
}

export interface PinGroups {
  /** Open pins in stored order; `number` is the marker the page shows (null: detached). */
  open: Array<{ pin: DesignPin; number: number | null }>;
  done: DesignPin[];
  /** Open pins not sent yet. */
  unsent: number;
}

export function groupPins(pins: readonly DesignPin[], detached: ReadonlySet<string>): PinGroups {
  let marker = 0;
  const open = pins
    .filter((pin) => !pin.resolved)
    .map((pin) => ({ pin, number: detached.has(pin.id) ? null : ++marker }));
  return {
    open,
    done: pins.filter((pin) => pin.resolved),
    unsent: open.filter((entry) => !entry.pin.sentAt).length
  };
}

/** The open comments with a film moment, numbered as the panel numbers them; a detached pin has no number and no mark. */
export function filmMarks(
  pins: readonly DesignPin[],
  detached: ReadonlySet<string>
): DesignFilmMark[] {
  return groupPins(pins, detached).open.flatMap(({ pin, number }) =>
    pin.at !== undefined && number !== null ? [{ id: pin.id, n: number, at: pin.at }] : []
  );
}
