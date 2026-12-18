/** The fixed onboarding window: its design size, and how far a small screen shrinks it. */

/** The size every step is laid out at, in logical pixels. */
export const ONBOARDING_DESIGN_SIZE = { width: 1000, height: 680 } as const;

/**
 * Share of a screen the window may take; leaves room for the taskbar and a margin.
 * @provenance design — the Windows installer's `SCREEN_SHARE`, so both first-run windows shrink alike.
 */
export const SCREEN_SHARE = 0.86;

export interface LogicalExtent {
  width: number;
  height: number;
}

export interface OnboardingWindowFit {
  /** The window size, the design size scaled to fit with its aspect ratio kept. */
  size: LogicalExtent;
  /** The factor applied to the window and, as webview zoom, to the content (1 = no shrink). */
  scale: number;
}

/** The design size shrunk to fit `screen` (logical pixels); unknown screen or a big one: unchanged. */
export function onboardingWindowFit(screen: LogicalExtent | null): OnboardingWindowFit {
  const { width, height } = ONBOARDING_DESIGN_SIZE;
  const fits = screen && screen.width > 0 && screen.height > 0;
  const scale = fits
    ? Math.min((screen.width * SCREEN_SHARE) / width, (screen.height * SCREEN_SHARE) / height, 1)
    : 1;
  return { size: { width: width * scale, height: height * scale }, scale };
}
