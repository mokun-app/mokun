/** The file name of a deliverable the model titled but gave no path. */

import { trimEnds, trimTrailing } from "../utils/char-trim.js";

const MAX_TITLE_FILE_STEM_CHARS = 80; // @provenance cap
/** Path separators plus characters macOS, Linux or Windows reject in a file name. */
const FILE_NAME_HAZARD_RUN = /\s*[<>:"/\\|?*\u0000-\u001f\u007f]+\s*/g;
const WINDOWS_RESERVED_STEM = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/**
 * File stem for a deliverable the model titled but did not give a `path`.
 * The user named it ("Angebot Wartung", "Kostenbericht 2025"), so the name
 * keeps their casing and spacing; only path separators and characters invalid
 * in file names are replaced (a hyphen between words, a space next to one).
 * Leading dots never make a hidden file, trailing dots/spaces never survive.
 */
export function titleFileStem(raw: string, fallback: string): string {
  const cleaned = trimEnds(
    raw
      .normalize("NFC")
      .replace(FILE_NAME_HAZARD_RUN, (run) => (/\s/.test(run) ? " " : "-"))
      .replace(/\s+/g, " "),
    ".-",
    true
  );
  const stem = trimTrailing(
    Array.from(cleaned).slice(0, MAX_TITLE_FILE_STEM_CHARS).join(""),
    ".-",
    true
  );
  return stem && !WINDOWS_RESERVED_STEM.test(stem) ? stem : fallback;
}
