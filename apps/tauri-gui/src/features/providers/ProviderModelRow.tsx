/**
 * One model of a provider: its switch (= in the chat menu), the name or id, the
 * context window, "In chat" on the model chats run on, "Paused" while the
 * provider has no working key, and the limits button on a checked model.
 * Turning off the model chats run on asks once, right here (`InUseOffPopover`).
 */

import type { JSX } from "react";
import { useRef, useState } from "react";
import { Chip } from "../../ui/primitives/Chip.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  fontStacks,
  paletteFor,
  sizeStyle,
  tileSizes,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { compactNumber } from "../chat/ComposerContextPopover.js";
import { InUseOffPopover } from "./InUseOffPopover.js";
import { ModelLimitsPopover } from "./ModelLimitsPopover.js";
import type { ModelRowData } from "./provider-model-rows.js";
import type { TurnOffPlan } from "./provider-switch-plan.js";
import { modelLimitsSummary, type ModelOverrides } from "./provider-settings-model.js";

export interface ProviderModelRowProps {
  mode: ThemeMode;
  row: ModelRowData;
  /** What turning the switch off does; asked once when chats run on this model. */
  offPlan: TurnOffPlan;
  onToggle: () => void;
  onSetOverrides: (overrides: ModelOverrides) => void;
}

function ModelNames({
  mode,
  model,
  label,
  enabled,
  onlyOne
}: {
  mode: ThemeMode;
  model: string;
  label: string | undefined;
  enabled: boolean;
  onlyOne: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
      <span
        style={{
          fontFamily: label ? undefined : fontStacks.mono,
          ...sizeStyle("body"),
          color: enabled ? palette.ink : palette.inkSecondary,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {label ?? model}
      </span>
      {label ? (
        <span
          style={{
            fontFamily: fontStacks.mono,
            ...sizeStyle("caption"),
            color: palette.inkMuted,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {model}
        </span>
      ) : null}
      {onlyOne ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
          {uiText("providerPane.model.onlyOne")}
        </span>
      ) : null}
    </span>
  );
}

export function ProviderModelRow({
  mode,
  row,
  offPlan,
  onToggle,
  onSetOverrides
}: ProviderModelRowProps): JSX.Element {
  const palette = paletteFor(mode);
  const { model, entry } = row;
  const enabled = entry !== undefined;
  const summary = modelLimitsSummary(entry);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const limitsRef = useRef<HTMLSpanElement>(null);
  const switchRef = useRef<HTMLSpanElement>(null);
  const only = enabled && offPlan.kind === "only";
  const switchName = row.paused
    ? uiText("providerPane.model.pausedLabel", { model: entry?.label ?? model })
    : (entry?.label ?? model);

  const toggle = (): void => {
    if (enabled && offPlan.kind === "switch") setAsking(true);
    else if (!only) onToggle();
  };

  return (
    <div
      role="listitem"
      className="cx-hover-row"
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: 40,
        padding: "4px 10px 4px 12px",
        opacity: row.paused ? 0.62 : 1
      }}
    >
      <span ref={switchRef} style={{ display: "inline-flex" }}>
        <Switch
          mode={mode}
          size="small"
          checked={enabled}
          disabled={only}
          label={switchName}
          onToggle={toggle}
        />
      </span>
      <ModelNames mode={mode} model={model} label={entry?.label} enabled={enabled} onlyOne={only} />
      {summary ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary, flexShrink: 0 }}>
          {summary}
        </span>
      ) : null}
      {row.contextTokens ? (
        <span
          style={{
            ...sizeStyle("caption"),
            color: palette.inkSecondary,
            flexShrink: 0,
            textAlign: "end"
          }}
        >
          {uiText("providerPane.all.context", {
            size: compactNumber(row.contextTokens).toLowerCase()
          })}
        </span>
      ) : null}
      {row.live ? (
        <span style={{ ...sizeStyle("caption", "semibold"), color: palette.accent, flexShrink: 0 }}>
          {uiText("providers.row.inChat")}
        </span>
      ) : null}
      {row.paused ? (
        <Chip mode={mode} size="compact" tone="neutral">
          {uiText("providerPane.model.paused")}
        </Chip>
      ) : null}
      <span ref={limitsRef} style={{ display: "inline-flex", width: tileSizes.sm }}>
        {enabled ? (
          <ToolbarButton
            mode={mode}
            label={uiText("providers.row.limits")}
            glyph="sliders-horizontal"
            size={tileSizes.sm}
            pressed={editing}
            onClick={() => setEditing((open) => !open)}
          />
        ) : null}
      </span>
      {asking && offPlan.kind === "switch" ? (
        <InUseOffPopover
          mode={mode}
          successor={offPlan.successor}
          anchorRef={switchRef}
          onKeep={() => setAsking(false)}
          onTurnOff={() => {
            setAsking(false);
            onToggle();
          }}
        />
      ) : null}
      {editing && enabled ? (
        <ModelLimitsPopover
          mode={mode}
          model={model}
          entry={entry}
          anchorRef={limitsRef}
          onClose={() => setEditing(false)}
          onSave={(overrides) => {
            onSetOverrides(overrides);
            setEditing(false);
          }}
        />
      ) : null}
    </div>
  );
}
