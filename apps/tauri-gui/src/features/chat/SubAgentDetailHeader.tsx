/** The head of a sub-agent's details: its icon and name, a line of facts, and the stop while it runs. */

import type { JSX } from "react";
import {
  SUB_AGENT_OUTCOME_LABEL,
  subAgentElapsedLabel,
  subAgentStepCountLabel,
  subAgentTokensLabel,
  type SubAgentRowModel
} from "../../domain/sub-agents.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  paletteFor,
  roleStyle,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { StopButton } from "./StopCommandButton.js";
import { SubAgentIcon, SubAgentTypeFact } from "./SubAgentIcon.js";
import { subAgentStatusTint } from "./SubAgentStatusGlyph.js";

export function SubAgentDetailHeader({
  mode,
  name,
  model,
  now,
  inset,
  endInset,
  stop
}: {
  mode: ThemeMode;
  name: string;
  model: SubAgentRowModel;
  now: number;
  inset: number;
  endInset: number;
  /** Ends the run while it goes on; false when it could not be stopped. */
  stop: (() => Promise<boolean>) | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <header
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: `22px ${inset}px 16px`,
        paddingInlineEnd: inset + endInset,
        boxShadow: `inset 0 -1px 0 ${withAlpha(palette.borderSoft, 0.6)}`
      }}
    >
      <SubAgentIcon icon={model.icon} size={48} muted={model.status === "interrupted"} />
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <h2
          style={{
            margin: 0,
            ...roleStyle("panelTitle"),
            color: palette.ink,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {name}
        </h2>
        <Facts mode={mode} model={model} now={now} />
      </div>
      {stop ? (
        <span style={{ marginInlineStart: "auto", display: "inline-flex" }}>
          <StopButton label={uiText("chat.subAgent.stop")} stop={stop} />
        </span>
      ) : null}
    </header>
  );
}

function Facts({
  mode,
  model,
  now
}: {
  mode: ThemeMode;
  model: SubAgentRowModel;
  now: number;
}): JSX.Element {
  const tokens = subAgentTokensLabel(model.tokens);
  const facts = [
    SUB_AGENT_OUTCOME_LABEL[model.status],
    subAgentStepCountLabel(model.rail.length + model.omittedSteps),
    subAgentElapsedLabel(model.startedAt, model.endedAt ?? now),
    ...(tokens ? [tokens] : [])
  ];
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: 6,
        ...sizeStyle("body"),
        color: paletteFor(mode).inkMuted,
        fontVariantNumeric: "tabular-nums"
      }}
    >
      <SubAgentTypeFact model={model} />
      {facts.map((fact, index) => (
        <span key={index} style={{ display: "inline-flex", gap: 6, whiteSpace: "nowrap" }}>
          {index > 0 ? <span aria-hidden="true">·</span> : null}
          <span
            style={
              index === 0
                ? { color: withAlpha(subAgentStatusTint(model.status, mode), 0.9) }
                : undefined
            }
          >
            {fact}
          </span>
        </span>
      ))}
    </div>
  );
}
