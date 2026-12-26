/**
 * The time zone of the machine the runtime serves, as its own clients report
 * it. A long-lived runtime cannot see the user travel: the process keeps the
 * zone it started in. The local clients (Mac, Tauri) send the IANA zone with
 * their requests; this is the one place that holds the latest valid one.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { validTimeZone } from "../sub-agent/schedule-clock.js";

export const HOST_TIME_ZONE_HEADER = "x-mokun-time-zone";

let current: string | undefined;
const listeners = new Set<(zone: string | undefined) => void>();

/** The reported zone; undefined until a client reported one (the process zone then applies). */
export function hostTimeZone(): string | undefined {
  return current;
}

/**
 * Takes a client's report. An unknown or empty value is ignored; a zone that
 * differs from the held one is stored and announced. True when it changed.
 */
export function noteHostTimeZone(reported: string | string[] | undefined): boolean {
  const value = validTimeZone(Array.isArray(reported) ? reported[0]?.trim() : reported?.trim());
  if (!value || value === current) return false;
  current = value;
  for (const listener of listeners) {
    try {
      listener(value);
    } catch (error) {
      noteSuppressedError("host-time-zone.listener", error, "best-effort");
    }
  }
  return true;
}

export function onHostTimeZoneChange(listener: (zone: string | undefined) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
