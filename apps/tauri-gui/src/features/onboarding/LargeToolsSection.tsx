/**
 * "Large tools" on the connect step: the runtime's onboarding tool choices
 * with one switch each; Settings › Active tools has every single tool. A
 * switched-off tool is still fetched when a chat needs it. A switch saves at
 * once through the onboarding's settings save.
 */

import type { JSX } from "react";
import { activeToolGroupTitle, groupSummary, isGroupOn } from "../../domain/active-tools.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { Switch } from "../../ui/primitives/Switch.js";
import {
  controlSizes,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { LargeTools } from "./use-large-tools.js";

export function LargeToolsSection({
  mode,
  tools
}: {
  mode: ThemeMode;
  tools: LargeTools;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { groups, switches, failure, saveError, switchGroup } = tools;
  return (
    <section style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}>
        {uiText("onboarding.connect.tools")}
      </h2>
      <div
        style={{
          padding: "14px 16px",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          borderRadius: radii.card,
          background: palette.panelBackground,
          boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
        }}
      >
        <p
          style={{
            margin: 0,
            lineHeight: 1.45,
            ...sizeStyle("bodySmall"),
            color: palette.inkMuted
          }}
        >
          {uiText("onboarding.connect.toolsNote")}
        </p>
        {saveError ? <InlineError mode={mode}>{saveError}</InlineError> : null}
        {groups ? (
          <ul
            style={{
              listStyle: "none",
              margin: 0,
              padding: 0,
              display: "flex",
              flexDirection: "column"
            }}
          >
            {groups.map((group) => {
              const label = activeToolGroupTitle(group);
              return (
                <li
                  key={group.id}
                  title={groupSummary(group) ?? undefined}
                  style={{
                    height: controlSizes.row,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    ...sizeStyle("body"),
                    color: palette.ink
                  }}
                >
                  {label}
                  <Switch
                    mode={mode}
                    size="small"
                    label={label}
                    checked={isGroupOn(group, switches)}
                    onToggle={() => switchGroup(group, !isGroupOn(group, switches))}
                  />
                </li>
              );
            })}
          </ul>
        ) : failure ? (
          <InlineError mode={mode}>{failure}</InlineError>
        ) : (
          <Spinner size="small" label={uiText("settings.activeTools.loading")} />
        )}
      </div>
    </section>
  );
}
