/**
 * The bar's one Model · Thinking chip. A single anchored popover holds both:
 * the thinking levels as a segmented row on top, the provider-grouped model
 * list below, a provider warning when the default provider is unreachable and
 * the "Manage models…" footer. Without `thinking` (the Design start page, a
 * design chat) it is the model picker alone. The model name shortens in the
 * composer's width tiers, the thinking label folds away at XS (`composer.css`).
 */

import type { JSX } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  orderedForPicker,
  withOwnModel,
  type ProviderModelOption
} from "../providers/model-catalog.js";
import {
  composerModelDisplayName,
  middleTruncate,
  modelPillMaxChars,
  thinkingPillLabel,
  thinkingSubtitle
} from "../../domain/composer-affordances.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  type ThemeMode,
  radii,
  withAlpha,
  iconSizes,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { Eyebrow } from "../../ui/primitives/Eyebrow.js";
import { ComposerModelsList } from "./ComposerModelsList.js";
import { ComposerPopoverAnchor } from "./ComposerPopover.js";
import {
  composerProfileControls,
  useComposerProfile,
  useModelTriggerLayout
} from "./composer-profile.js";
import {
  useProviderWarning,
  useProviderWarningOpen,
  useRevalidateLocalProviders
} from "./provider-warning.js";
import { Button } from "../../ui/primitives/Button.js";
import { uiText } from "../../i18n/ui-text.js";

/**
 * Model-name cap of the widest tier, in px (`.cx-model-name` in `composer.css`).
 * @provenance design — wide enough for a typical quantised model name; narrower tiers cap it in CSS.
 */
const MODEL_LABEL_MAX = 200;

export interface ThinkingChoice {
  variants: ReadonlyArray<{ id: string; label: string }>;
  mode: string | null;
  onSelect?: ((id: string) => void) | undefined;
}

export interface ComposerModelThinkingPickerProps {
  mode: ThemeMode;
  activeModel?: string | null | undefined;
  activeProvider?: string | null | undefined;
  availableModels?: ReadonlyArray<string> | undefined;
  modelOptions?: ReadonlyArray<ProviderModelOption> | undefined;
  onSelectModel?: ((model: string, provider?: string) => void) | undefined;
  /** Opens the Providers view ("Manage models…"). */
  onOpenProviders?: (() => void) | undefined;
  /** Nothing selected: the chip reads "Choose a model" in the accent colour. */
  modelMissing?: boolean | undefined;
  /** Opens the picker whenever this changes (a send with no model). */
  openRequest?: number | undefined;
  /** Absent: the chip is the model picker alone. */
  thinking?: ThinkingChoice | undefined;
  /** Where the popover opens: above the bar, or below a trigger near the top of a page. */
  popoverSide?: "top" | "bottom";
}

function ThinkingSegments({
  mode,
  thinking
}: {
  mode: ThemeMode;
  thinking: ThinkingChoice;
}): JSX.Element {
  const palette = paletteFor(mode);
  if (thinking.variants.length === 0) {
    return (
      <p style={{ margin: 0, ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
        {uiText("chat.thinking.levelFixed")}
      </p>
    );
  }
  return (
    <div
      role="radiogroup"
      aria-label={uiText("chat.thinking.level")}
      title={uiText("chat.thinking.levelHelp")}
      style={{
        display: "flex",
        gap: 2,
        padding: 2,
        borderRadius: radii.control,
        background: palette.panelMuted
      }}
    >
      {thinking.variants.map((level) => {
        const on = thinking.mode === level.id;
        return (
          <button
            key={level.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-popover-item=""
            title={thinkingSubtitle(level.id)}
            onClick={() => thinking.onSelect?.(level.id)}
            className="cx-picker-row"
            style={{
              flex: "1 1 0",
              height: 28,
              borderRadius: radii.row,
              ...sizeStyle("caption", "semibold"),
              color: on ? palette.ink : palette.inkSecondary,
              background: on ? palette.panelBackground : "transparent",
              boxShadow: on ? `0 1px 2px ${palette.borderSoft}` : "none"
            }}
          >
            {level.label}
          </button>
        );
      })}
    </div>
  );
}

function ChipTrigger({
  mode,
  open,
  interactive,
  model,
  display,
  attention,
  providerWarning,
  thinkingLabel,
  controllable,
  onToggle
}: {
  mode: ThemeMode;
  open: boolean;
  interactive: boolean;
  model: string;
  display: string;
  attention: boolean;
  providerWarning: string | undefined;
  thinkingLabel: string | null;
  controllable: boolean;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      aria-label={uiText("composer.modelAndThinking")}
      aria-expanded={open}
      aria-haspopup="menu"
      data-popover-trigger=""
      title={providerWarning ?? uiText("chat.composer.modelTitle", { model })}
      disabled={!interactive}
      onClick={onToggle}
      className="cx-composer-ctl cx-bar-pill"
      style={{
        border: "1px solid transparent",
        background: "transparent",
        color: attention ? palette.accent : palette.inkSecondary,
        fontFamily: fontStacks.chrome,
        ...sizeStyle("caption", "semibold"),
        whiteSpace: "nowrap"
      }}
    >
      {providerWarning ? (
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.warning }}>
          <PhosphorGlyph id="warning" size={iconSizes.caption} />
        </span>
      ) : null}
      <span className="cx-bar-text cx-model-name">
        {middleTruncate(display, modelPillMaxChars(MODEL_LABEL_MAX))}
      </span>
      {thinkingLabel ? (
        <>
          <span aria-hidden="true" className="cx-think-label" style={{ color: palette.inkMuted }}>
            ·
          </span>
          <span
            data-thinking-fixed={controllable ? undefined : ""}
            className="cx-bar-text cx-think-label"
            style={{ color: controllable ? palette.inkSecondary : palette.inkMuted }}
          >
            {thinkingLabel}
          </span>
        </>
      ) : null}
      <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
        <PhosphorGlyph id="caret-down" size={iconSizes.caption} />
      </span>
    </button>
  );
}

/** The start page's trigger: "Model ⌄" over the name, in the shape of the design-system field. */
function FieldTrigger(props: {
  mode: ThemeMode;
  open: boolean;
  interactive: boolean;
  model: string;
  display: string;
  providerWarning: string | undefined;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <button
      type="button"
      aria-label={uiText("composer.modelAndThinking")}
      aria-expanded={props.open}
      aria-haspopup="menu"
      data-popover-trigger=""
      title={props.providerWarning ?? uiText("chat.composer.modelTitle", { model: props.model })}
      disabled={!props.interactive}
      onClick={props.onToggle}
      className="cx-press"
      style={{
        display: "grid",
        gridTemplateColumns: "auto auto",
        justifyContent: "start",
        alignItems: "center",
        columnGap: 6,
        height: 40,
        padding: "0 10px",
        borderRadius: radii.control,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
        background: props.open ? withAlpha(palette.panelMuted, 0.6) : "transparent",
        fontFamily: fontStacks.chrome,
        textAlign: "start"
      }}
    >
      <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
        {uiText("chat.composer.model")}
      </span>
      <span aria-hidden="true" style={{ color: palette.inkMuted, display: "inline-flex" }}>
        <PhosphorGlyph id={props.open ? "caret-up" : "caret-down"} size={iconSizes.chevron} />
      </span>
      <span
        style={{
          gridColumn: "1 / -1",
          ...sizeStyle("label", "semibold"),
          color: palette.ink,
          maxWidth: MODEL_LABEL_MAX,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {props.display}
      </span>
    </button>
  );
}

function ProviderWarningNote(props: {
  mode: ThemeMode;
  text: string;
  onOpenProvider: (() => void) | undefined;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <p
      role="note"
      style={{
        margin: 0,
        display: "flex",
        gap: 8,
        ...roleStyle("caption", "inherit"),
        color: palette.warning
      }}
    >
      <PhosphorGlyph id="warning" size={iconSizes.inline} />
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{props.text}</span>
      {props.onOpenProvider ? (
        <Button
          mode={props.mode}
          variant="ghost"
          size="compact"
          style={{ flexShrink: 0 }}
          onClick={props.onOpenProvider}
        >
          {uiText("providerPane.picker.openProvider")}
        </Button>
      ) : null}
    </p>
  );
}

function usePickerOptions(input: {
  modelOptions: ReadonlyArray<ProviderModelOption> | undefined;
  availableModels: ReadonlyArray<string> | undefined;
  activeProvider: string | null | undefined;
  activeModel: string | null | undefined;
}): ProviderModelOption[] {
  const { modelOptions, availableModels, activeProvider, activeModel } = input;
  return useMemo(
    () =>
      orderedForPicker(
        withOwnModel(
          modelOptions && modelOptions.length > 0
            ? modelOptions
            : (availableModels ?? []).map((model) => ({ provider: activeProvider ?? "", model })),
          { provider: activeProvider ?? "", model: activeModel ?? "" }
        ),
        activeProvider ?? ""
      ),
    [modelOptions, availableModels, activeProvider, activeModel]
  );
}

export function ComposerModelThinkingPicker({
  mode,
  activeModel,
  activeProvider,
  availableModels,
  modelOptions,
  onSelectModel,
  onOpenProviders,
  modelMissing = false,
  openRequest = 0,
  thinking,
  popoverSide = "top"
}: ComposerModelThinkingPickerProps): JSX.Element {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (openRequest > 0) setOpen(true);
  }, [openRequest]);
  // Only an open asks; a re-render with a new callback does not.
  const revalidateLocal = useRef<(() => void) | undefined>(undefined);
  revalidateLocal.current = useRevalidateLocalProviders();
  useEffect(() => {
    if (open) revalidateLocal.current?.();
  }, [open]);
  const options = usePickerOptions({ modelOptions, availableModels, activeProvider, activeModel });
  const providerWarning = useProviderWarning();
  const openWarnedProvider = useProviderWarningOpen();
  const interactive = Boolean(onSelectModel) || Boolean(onOpenProviders) || Boolean(thinking);
  const modelLabel = composerProfileControls(useComposerProfile()).modelLabel;
  const chosen = options.find(
    (option) =>
      option.model === activeModel &&
      (!option.provider || !activeProvider || option.provider === activeProvider)
  );
  const display = activeModel
    ? chosen?.displayName?.trim() || (modelLabel ?? composerModelDisplayName)(activeModel)
    : uiText(modelMissing ? "chat.composer.chooseModel" : "chat.composer.model");
  const layout = useModelTriggerLayout();
  const controllable = thinking !== undefined && thinking.variants.length > 0;
  // Levels unknown until the provider declares them: the chip still reads "On".
  const thinkingLabel =
    thinking && !modelMissing
      ? thinkingPillLabel(
          thinking.mode ?? thinking.variants[0]?.id ?? "on",
          thinking.variants,
          controllable || thinking.variants.length === 0
        )
      : null;

  return (
    <ComposerPopoverAnchor
      mode={mode}
      open={open}
      onClose={() => setOpen(false)}
      label={uiText("composer.modelAndThinking")}
      role="dialog"
      side={popoverSide}
      align="end"
      width={336}
      footer={
        onOpenProviders
          ? {
              label: uiText("chat.pickers.manageModels"),
              onClick: () => {
                setOpen(false);
                onOpenProviders();
              }
            }
          : undefined
      }
      trigger={
        layout === "field" ? (
          <FieldTrigger
            mode={mode}
            open={open}
            interactive={interactive}
            model={activeModel ?? ""}
            display={display}
            providerWarning={providerWarning}
            onToggle={() => setOpen((value) => !value)}
          />
        ) : (
          <ChipTrigger
            mode={mode}
            open={open}
            interactive={interactive}
            model={activeModel ?? ""}
            display={display}
            attention={modelMissing && !activeModel}
            providerWarning={providerWarning}
            thinkingLabel={thinkingLabel}
            controllable={controllable}
            onToggle={() => setOpen((value) => !value)}
          />
        )
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {thinking ? (
          <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <Eyebrow mode={mode}>{uiText("composer.thinking")}</Eyebrow>
            <ThinkingSegments mode={mode} thinking={thinking} />
          </section>
        ) : null}
        {providerWarning ? (
          <ProviderWarningNote
            mode={mode}
            text={providerWarning}
            onOpenProvider={
              openWarnedProvider
                ? () => {
                    setOpen(false);
                    openWarnedProvider();
                  }
                : undefined
            }
          />
        ) : null}
        <ComposerModelsList
          mode={mode}
          options={options}
          isSelected={(option) =>
            option.model === activeModel &&
            (!option.provider || !activeProvider || option.provider === activeProvider)
          }
          onSelect={(option) => {
            setOpen(false);
            onSelectModel?.(option.model, option.provider || undefined);
          }}
        />
      </div>
    </ComposerPopoverAnchor>
  );
}
