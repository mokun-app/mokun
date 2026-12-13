/**
 * The agent dock: a floating pill at the bottom of the page area (absolute,
 * so the page never shifts) that says who drives and what the agent does,
 * with "Selbst steuern" (the agent waits for the user), "Weiter" (hands the
 * page back) and Stop (ends the run). It moves to the top when it would cover
 * the agent's target and sits above an open DevTools drawer.
 */

import type { JSX } from "react";
import type { BrowserPaneView } from "../../domain/browser-pane.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  elevation,
  iconSizes,
  layers,
  paletteFor,
  radii,
  sizeStyle,
  weights,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { DockPlacement } from "./browser-agent-dock.js";
import type { BrowserAgentControls } from "./use-browser-drive.js";

export interface BrowserAgentDockProps {
  mode: ThemeMode;
  pane: BrowserPaneView;
  placement: DockPlacement;
  controls: BrowserAgentControls;
}

/** The action line: "Schritt 2/5 · Clicked “Sign in”"; the step only where the runtime knows the total. */
export function dockDetail(pane: BrowserPaneView): string {
  const step = pane.agentIntent?.step;
  const label = pane.lastAction?.actor === "agent" ? pane.lastAction.label : "";
  return [step ? uiText("browser.agent.step", { index: step.index, total: step.total }) : "", label]
    .filter(Boolean)
    .join(" · ");
}

export function BrowserAgentDock({
  mode,
  pane,
  placement,
  controls
}: BrowserAgentDockProps): JSX.Element {
  const palette = paletteFor(mode);
  const driving = pane.userDriving === true;
  const detail = driving ? "" : dockDetail(pane);
  return (
    <div
      data-agent-dock={placement.side}
      style={{
        position: "absolute",
        left: 12,
        right: 12,
        [placement.side]: placement.offset,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: layers.raised
      }}
    >
      <div
        className="cx-fade-in"
        style={{
          pointerEvents: "auto",
          maxWidth: "100%",
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "6px 6px 6px 14px",
          borderRadius: radii.composer,
          background: palette.panelBackground,
          border: `1px solid ${palette.borderSoft}`,
          boxShadow: elevation("popover")
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 8,
            height: 8,
            flexShrink: 0,
            borderRadius: radii.pill,
            background: driving ? palette.inkMuted : palette.accent,
            boxShadow: `0 0 0 4px ${withAlpha(driving ? palette.inkMuted : palette.accentFill, 0.22)}`
          }}
        />
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
          <span
            style={{
              ...sizeStyle("caption"),
              fontWeight: weights.semibold,
              color: palette.ink,
              whiteSpace: "nowrap"
            }}
          >
            {driving ? uiText("browser.agent.dockDrivenTitle") : uiText("browser.agent.dockTitle")}
          </span>
          {detail ? (
            <span
              style={{
                ...sizeStyle("badge"),
                color: palette.inkSecondary,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {detail}
            </span>
          ) : null}
        </div>
        <Button
          mode={mode}
          variant="secondary"
          size="compact"
          aria-label={
            driving ? uiText("browser.agent.resumeLabel") : uiText("browser.agent.takeLabel")
          }
          onClick={driving ? controls.release : controls.take}
        >
          {driving ? (
            uiText("browser.agent.resume")
          ) : (
            <>
              <PhosphorGlyph id="hand-palm" size={iconSizes.tiny} />
              {uiText("browser.agent.take")}
            </>
          )}
        </Button>
        <ToolbarButton
          mode={mode}
          label={uiText("browser.agent.stopLabel")}
          glyph="stop"
          onClick={controls.stop}
        />
      </div>
    </div>
  );
}
