/**
 * Header of the DevTools drawer: the Console / Network tabs with their count
 * badges, "Attach error to chat" (only while the log holds an error) and close.
 */

import type { JSX } from "react";
import type { DevtoolsList, DevtoolsLogs } from "../../domain/browser-devtools.js";
import { Badge, type BadgeTone } from "../../ui/primitives/Badge.js";
import { Button } from "../../ui/primitives/Button.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, radii, sizeStyle, weights, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BrowserDevtoolsHeaderProps {
  mode: ThemeMode;
  tab: DevtoolsList;
  logs: DevtoolsLogs | null;
  onTab: (tab: DevtoolsList) => void;
  /** Null while there is nothing to attach. */
  onAttachError: (() => void) | null;
  onClose: () => void;
}

interface TabSpec {
  id: DevtoolsList;
  label: string;
  badges: Array<[BadgeTone, number]>;
}

function tabSpecs(logs: DevtoolsLogs | null): TabSpec[] {
  const counts = logs?.console.counts;
  return [
    {
      id: "console",
      label: uiText("browser.devtools.console"),
      badges: [
        ["danger", counts?.error ?? 0],
        ["warning", counts?.warning ?? 0]
      ]
    },
    {
      id: "network",
      label: uiText("browser.devtools.network"),
      badges: [["muted", logs?.network.counts.total ?? 0]]
    }
  ];
}

export function BrowserDevtoolsHeader({
  mode,
  tab,
  logs,
  onTab,
  onAttachError,
  onClose
}: BrowserDevtoolsHeaderProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{ display: "flex", alignItems: "center", gap: 4, padding: "4px 8px", flex: "none" }}
    >
      <div
        role="tablist"
        aria-label={uiText("browser.devtools.title")}
        style={{ display: "flex", gap: 2 }}
      >
        {tabSpecs(logs).map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            onClick={() => onTab(entry.id)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "4px 10px",
              borderRadius: radii.toolbarButton,
              background: tab === entry.id ? palette.chromeRaised : "transparent",
              color: tab === entry.id ? palette.ink : palette.inkMuted,
              fontWeight: tab === entry.id ? weights.semibold : weights.medium,
              ...sizeStyle("caption")
            }}
          >
            {entry.label}
            {entry.badges
              .filter(([tone, n]) => n > 0 || tone === "muted")
              .map(([tone, n]) => (
                <Badge key={tone} mode={mode} tone={tone}>
                  {String(n)}
                </Badge>
              ))}
          </button>
        ))}
      </div>
      <div style={{ flex: 1 }} />
      {onAttachError ? (
        <Button mode={mode} variant="secondary" size="compact" onClick={onAttachError}>
          {uiText("browser.devtools.attachError")}
        </Button>
      ) : null}
      <ToolbarButton
        mode={mode}
        label={uiText("browser.devtools.close")}
        glyph="caret-down"
        onClick={onClose}
      />
    </div>
  );
}
