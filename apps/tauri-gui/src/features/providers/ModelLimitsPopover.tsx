/**
 * Per-model overrides of a checked model (Swift `ModelLimitsPopover`): context
 * window, max output and the catalog model a custom name stands for. Empty
 * fields mean automatic; the runtime owns their meaning.
 */

import { TextField } from "../../ui/primitives/TextField.js";
import type { JSX, RefObject } from "react";
import { useState } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { PopoverPanel, POPOVER_METRICS } from "../../ui/primitives/Popover.js";
import { fontStacks, paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { providerFieldLabelStyle } from "./provider-field-style.js";
import {
  formatTokenCount,
  parseTokenCount,
  type EnabledModel,
  type ModelOverrides
} from "./provider-settings-model.js";
import { uiText } from "../../i18n/ui-text.js";

const WIDTH = 300;

export interface ModelLimitsPopoverProps {
  mode: ThemeMode;
  model: string;
  entry: EnabledModel | undefined;
  anchorRef: RefObject<HTMLElement | null>;
  onSave: (overrides: ModelOverrides) => void;
  onClose: () => void;
}

export function ModelLimitsPopover({
  mode,
  model,
  entry,
  anchorRef,
  onSave,
  onClose
}: ModelLimitsPopoverProps): JSX.Element {
  const palette = paletteFor(mode);
  const [context, setContext] = useState(formatTokenCount(entry?.contextTokens));
  const [output, setOutput] = useState(formatTokenCount(entry?.outputTokens));
  const [ref, setRef] = useState(entry?.ref ?? "");
  const field = (
    label: string,
    value: string,
    set: (next: string) => void,
    placeholder: string
  ) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={providerFieldLabelStyle(palette)}>{label}</span>
      <TextField
        mode={mode}
        fluid
        size="large"
        mono
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => set(event.target.value)}
      />
    </label>
  );
  return (
    <PopoverPanel
      mode={mode}
      label={uiText("providers.limits.label", { model })}
      width={WIDTH}
      arrowX={WIDTH - 22}
      anchorRef={anchorRef}
      onClose={onClose}
      style={{ top: 34 + POPOVER_METRICS.arrowHeight, right: 0 }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <span
          style={{
            fontFamily: fontStacks.mono,
            ...sizeStyle("body"),
            color: palette.ink,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {model}
        </span>
        {field(
          uiText("providers.limits.context"),
          context,
          setContext,
          uiText("providers.limits.automatic")
        )}
        {field(
          uiText("providers.limits.output"),
          output,
          setOutput,
          uiText("providers.limits.automatic")
        )}
        {field(
          uiText("providers.limits.sameAs"),
          ref,
          setRef,
          uiText("providers.limits.sameAsPlaceholder")
        )}
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
          {uiText("providers.limits.note")}
        </span>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <Button mode={mode} size="compact" onClick={() => onSave({})}>
            {uiText("providers.limits.useAutomatic")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            size="compact"
            onClick={() => {
              const contextTokens = parseTokenCount(context);
              const outputTokens = parseTokenCount(output);
              const trimmedRef = ref.trim();
              onSave({
                ...(contextTokens ? { contextTokens } : {}),
                ...(outputTokens ? { outputTokens } : {}),
                ...(trimmedRef ? { ref: trimmedRef } : {})
              });
            }}
          >
            {uiText("providers.limits.save")}
          </Button>
        </div>
      </div>
    </PopoverPanel>
  );
}
