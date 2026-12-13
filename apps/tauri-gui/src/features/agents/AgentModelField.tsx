/**
 * The editor's model and thinking choice: the composer's own model-and-thinking
 * picker over the existing model list (no second catalog), "App default" to
 * clear both picks, and the notes the runtime's verdict asks for
 * (`getModelServingSlots`): `warn` (a background run slows running chats on a
 * server that decodes one request at a time) and `gated` (unattended runs wait
 * their turn on it). The client decides nothing about where a model is served.
 */

import { useEffect, useState, type JSX } from "react";
import { effectiveModel } from "../../domain/agent-editor.js";
import type { AgentModelRef, ModelServingView } from "../../domain/agents.js";
import type { ModelThinkingView } from "../../domain/model-thinking.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { ComposerModelThinkingPicker } from "../chat/ComposerModelThinkingPicker.js";
import type { ProviderModelOption } from "../providers/model-catalog.js";

export interface AgentModelFieldProps {
  mode: ThemeMode;
  /** The agent's own pick; null = the app default. */
  value: AgentModelRef | null;
  /** The model a run uses without a pick (null when none is set up). */
  appDefault: AgentModelRef | null;
  modelOptions: ReadonlyArray<ProviderModelOption>;
  disabled?: boolean;
  /** The agent's own thinking level; null = the app setting. */
  thinking: string | null;
  onChange: (model: AgentModelRef | null) => void;
  onThinking: (level: string) => void;
  servingFor: (model: AgentModelRef) => Promise<ModelServingView | null>;
  thinkingFor: (model: AgentModelRef) => Promise<ModelThinkingView | null>;
  openProviders?: (() => void) | undefined;
}

export function AgentModelField({
  mode,
  value,
  appDefault,
  modelOptions,
  disabled = false,
  thinking,
  onChange,
  onThinking,
  servingFor,
  thinkingFor,
  openProviders
}: AgentModelFieldProps): JSX.Element {
  const palette = paletteFor(mode);
  const effective = effectiveModel(value, appDefault);
  const [serving, setServing] = useState<ModelServingView | null>(null);
  const [offered, setOffered] = useState<ModelThinkingView | null>(null);
  const provider = effective?.provider;
  const id = effective?.id;

  useEffect(() => {
    setServing(null);
    if (!provider || !id) return;
    let cancelled = false;
    void servingFor({ provider, id }).then((answer) => {
      if (!cancelled) setServing(answer);
    });
    return () => {
      cancelled = true;
    };
  }, [provider, id, servingFor]);

  useEffect(() => {
    setOffered(null);
    if (!provider || !id) return;
    let cancelled = false;
    void thinkingFor({ provider, id }).then((answer) => {
      if (!cancelled) setOffered(answer);
    });
    return () => {
      cancelled = true;
    };
  }, [provider, id, thinkingFor]);

  return (
    <>
      <SettingsRow mode={mode} title={uiText("agents.editor.modelLabel")}>
        <div style={{ pointerEvents: disabled ? "none" : "auto", opacity: disabled ? 0.6 : 1 }}>
          <ComposerModelThinkingPicker
            mode={mode}
            activeModel={effective?.id ?? null}
            activeProvider={effective?.provider ?? null}
            modelOptions={modelOptions}
            onSelectModel={(model, selectedProvider) =>
              onChange({ provider: selectedProvider ?? appDefault?.provider ?? "", id: model })
            }
            onOpenProviders={openProviders}
            {...(offered && offered.levels.length > 0
              ? {
                  thinking: {
                    variants: offered.levels,
                    mode: thinking ?? offered.defaultLevelId,
                    onSelect: onThinking
                  }
                }
              : {})}
            popoverSide="bottom"
          />
        </div>
        {value || thinking ? (
          <Button
            mode={mode}
            size="compact"
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange(null)}
          >
            {uiText("agents.model.useDefault")}
          </Button>
        ) : (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {uiText("agents.model.isDefault")}
          </span>
        )}
      </SettingsRow>
      {serving?.warn ? <ServingNote mode={mode} text={uiText("agents.model.singleSlot")} /> : null}
      {serving?.gated ? <ServingNote mode={mode} text={uiText("agents.model.gated")} /> : null}
    </>
  );
}

function ServingNote({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <p
      role="note"
      style={{
        margin: "6px 0 0",
        display: "flex",
        gap: 8,
        ...sizeStyle("caption"),
        color: palette.warning
      }}
    >
      <PhosphorGlyph id="warning" size={iconSizes.inline} />
      <span style={{ minWidth: 0 }}>{text}</span>
    </p>
  );
}
