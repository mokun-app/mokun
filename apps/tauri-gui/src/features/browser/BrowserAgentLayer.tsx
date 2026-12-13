/**
 * Everything the pane says about the agent over the page: the cursor with its
 * target frame, and the dock while the agent acts or the user drives. A
 * persistent polite live region carries the state for assistive technology
 * (the cursor itself is decorative).
 */

import type { JSX } from "react";
import { intentToBox } from "../../domain/browser-agent-intent.js";
import type { BrowserPaneView, FittedImage } from "../../domain/browser-pane.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { BrowserAgentCursor } from "./BrowserAgentCursor.js";
import { BrowserAgentDock, dockDetail } from "./BrowserAgentDock.js";
import { dockPlacement } from "./browser-agent-dock.js";
import type { BrowserAgentControls } from "./use-browser-drive.js";

export interface BrowserAgentLayerProps {
  mode: ThemeMode;
  pane: BrowserPaneView | null;
  /** When `pane` was received (the intent's age counts from it). */
  receivedAt: number;
  fitted: FittedImage;
  viewport: { width: number; height: number };
  box: { width: number; height: number };
  devtoolsOpen: boolean;
  controls: BrowserAgentControls;
}

const VISUALLY_HIDDEN = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap"
} as const;

function announcement(pane: BrowserPaneView | null): string {
  if (pane?.userDriving) return uiText("browser.agent.dockDrivenTitle");
  if (!pane?.agentActing) return "";
  return [uiText("browser.agent.dockTitle"), dockDetail(pane)].filter(Boolean).join(" · ");
}

export function BrowserAgentLayer({
  mode,
  pane,
  receivedAt,
  fitted,
  viewport,
  box,
  devtoolsOpen,
  controls
}: BrowserAgentLayerProps): JSX.Element {
  const shown = pane !== null && (pane.agentActing || pane.userDriving === true);
  const target = pane?.agentIntent ? intentToBox(pane.agentIntent.rect, fitted, viewport) : null;
  return (
    <>
      <BrowserAgentCursor pane={pane} receivedAt={receivedAt} fitted={fitted} viewport={viewport} />
      {shown ? (
        <BrowserAgentDock
          mode={mode}
          pane={pane}
          placement={dockPlacement(target, box.height, devtoolsOpen)}
          controls={controls}
        />
      ) : null}
      <span role="status" aria-live="polite" style={VISUALLY_HIDDEN}>
        {announcement(pane)}
      </span>
    </>
  );
}
