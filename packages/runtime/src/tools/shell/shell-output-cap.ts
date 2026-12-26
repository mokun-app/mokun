// @provenance derived
const MIB = 1024 * 1024;

/**
 * Most output one shell task may emit before it is killed. A log of this size
 * is a runaway loop, not a build or test run (those print megabytes); left
 * alone it fills the disk, since a file-backed task's output is redirected
 * straight to a file.
 * @provenance cap
 */
export const SHELL_OUTPUT_CAP = 256 * MIB;

/**
 * How often a file-backed task's log is sized (the process writes it without
 * this runtime seeing a chunk). A tight loop writes up to ~1 GB/s, so a longer
 * interval would overshoot the cap by more than the cap.
 * @provenance design
 */
export const SHELL_OUTPUT_CAP_POLL_MS = 200;

/** What the model reads in the task's output once the cap stopped it. */
export function shellOutputCapNote(cap: number): string {
  const size = cap >= MIB ? `${Math.round(cap / MIB)} MB` : `${cap} bytes`;
  return `\n(stopped: output exceeded ${size} — the task was killed; the head and the latest output are kept above)`;
}
