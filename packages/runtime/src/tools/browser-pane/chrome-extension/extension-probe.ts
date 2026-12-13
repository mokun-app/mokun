/**
 * Whether the Mokun extension is installed in some browser profile of this
 * computer. A scan of the profile folders is warmed when a session starts and
 * renewed when the answer is older than `PROBE_TTL_MS`; a chat latches the
 * answer once, so a "yes" is reused and a "no" is scanned again first.
 */

import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { findExtensionProfiles, type ExtensionProfile } from "./extension-profiles.js";

/**
 * How long a scan result is trusted before the next request starts a new one.
 * @provenance design
 */
const PROBE_TTL_MS = 60_000;

/**
 * How long the first answer is waited for when a session latches it; a scan that is still running then
 * leaves the question open for the next prepare.
 * @provenance design
 */
const FIRST_SCAN_WAIT_MS = 3_000;

export class ExtensionProbe {
  private installed = false;
  /** A scan has finished without error: `installed` is a fact, not the default. */
  private known = false;
  private scannedAt = 0;
  private scanning: Promise<void> | null = null;

  constructor(
    private readonly scan: () => Promise<ExtensionProfile[]> = () => findExtensionProfiles(),
    private readonly now: () => number = Date.now
  ) {}

  /** Starts a scan unless the last result is still fresh (a new session reuses it). */
  warm(): void {
    if (!this.known || this.now() - this.scannedAt > PROBE_TTL_MS) void this.refresh();
  }

  /**
   * The answer to latch for a session. A "yes" is the last scan's (a stale one renews in the
   * background). Otherwise a scan is waited for, bounded, so an extension installed since the last
   * one is offered to this chat. Undefined while no scan succeeded.
   */
  async settled(waitMs: number = FIRST_SCAN_WAIT_MS): Promise<boolean | undefined> {
    if (this.installed) {
      this.warm();
      return true;
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, waitMs);
      timer.unref();
    });
    await Promise.race([this.refresh(), late]);
    clearTimeout(timer);
    return this.known ? this.installed : undefined;
  }

  /** Scans now (concurrent callers share the scan) and resolves with the new answer. */
  refresh(): Promise<boolean> {
    this.scanning ??= this.scan()
      .then((profiles) => {
        this.installed = profiles.length > 0;
        this.known = true;
      })
      .catch((error: unknown) => {
        noteSuppressedError("chrome-extension.probe", error, "best-effort");
      })
      .finally(() => {
        this.scannedAt = this.now();
        this.scanning = null;
      });
    return this.scanning.then(() => this.installed);
  }
}

let shared: ExtensionProbe | undefined;

/** The process's one probe. */
export function sharedExtensionProbe(): ExtensionProbe {
  shared ??= new ExtensionProbe();
  return shared;
}
