/**
 * Dialog geometry — replica of Swift `ShellModalMetrics` (`ShellModal.swift`).
 * One owner for the Settings / Customize / Projects dialog size, its sidebar
 * and the detail inset shared by headers and pane content.
 */

export const SHELL_MODAL_METRICS = {
  cornerRadius: 16,
  maxHeight: 880,
  horizontalMargin: 48,
  verticalMargin: 40,
  sidebarWidth: 244,
  /** Detail-column inset shared by the header and the pane content. */
  contentInset: 32,
  /** Below this dialog width the pane list collapses into a menu. */
  sidebarMinimumWidth: 720,
  /** Sub-agent details read as a focused sheet (Swift `detailMaximumSize`). */
  detailMaxWidth: 720,
  detailMaxHeight: 680
} as const;

export interface ShellModalSize {
  width: number;
  height: number;
}

/** The dialog inside the window margins, no wider than its content asks (`maxWidth`). */
export function shellModalSize(
  windowWidth: number,
  windowHeight: number,
  maxWidth = Number.POSITIVE_INFINITY
): ShellModalSize {
  const m = SHELL_MODAL_METRICS;
  return {
    width: Math.max(0, Math.min(maxWidth, windowWidth - m.horizontalMargin * 2)),
    height: Math.max(0, Math.min(m.maxHeight, windowHeight - m.verticalMargin * 2))
  };
}

/** Swift `ShellModalMetrics.size(for: .subAgent, …)`. */
export function shellModalDetailSize(windowWidth: number, windowHeight: number): ShellModalSize {
  const full = shellModalSize(windowWidth, windowHeight);
  return {
    width: Math.min(SHELL_MODAL_METRICS.detailMaxWidth, full.width),
    height: Math.min(SHELL_MODAL_METRICS.detailMaxHeight, full.height)
  };
}

/** Swift `ShellModalMetrics.size(for: .image, …)`: the whole window inside the margins. */
export function shellModalImageSize(windowWidth: number, windowHeight: number): ShellModalSize {
  const m = SHELL_MODAL_METRICS;
  return {
    width: Math.max(0, windowWidth - m.horizontalMargin * 2),
    height: Math.max(0, windowHeight - m.verticalMargin * 2)
  };
}

/** Swift `geometry.size.width >= 720` in `settingsLayout` / `CustomizeView`. */
export function shellModalShowsSidebar(dialogWidth: number): boolean {
  return dialogWidth >= SHELL_MODAL_METRICS.sidebarMinimumWidth;
}
