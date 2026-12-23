/** Step 6: what Mokun will use (with Change links) and three prompts to start with. */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { Personalization } from "../../domain/personalization.js";
import { countsLabel, importAppName, listOf } from "../import/import-labels.js";
import type { BroughtSummary } from "../import/import-brought.js";
import { modelLabel } from "./model-label.js";
import type { OnboardingExit, OnboardingStep, OnboardingSummary } from "./onboarding-steps.js";
import { RisoCup } from "./RisoPanel.js";
import { StepHeading } from "./StepHeading.js";
import { uiText } from "../../i18n/ui-text.js";

/** @provenance design — the width of the one centred column of the last step. */
const READY_COLUMN = 640;

/** @provenance design — how many connector names the summary spells out before "+N". */
const MAX_NAMES = 3;

export interface SummaryRow {
  step: OnboardingStep;
  label: string;
  text: string;
  done: boolean;
}

/** "Apps & tools": the connected apps' names, then how many large tools are off. */
function appsText(summary: OnboardingSummary): string {
  const names = summary.connectors.slice(0, MAX_NAMES).join(", ");
  const extra = summary.connectors.length - MAX_NAMES;
  const apps =
    summary.connectors.length === 0
      ? uiText("onboarding.ready.connectorsNone")
      : extra > 0
        ? uiText("onboarding.ready.connectorsMore", { names, extra })
        : names;
  return summary.largeToolsOff > 0
    ? `${apps} · ${uiText("onboarding.ready.toolsOff", { count: summary.largeToolsOff })}`
    : apps;
}

/** "Balanced · Warm · About you added"; "Default" when nothing is set. */
function youText(value: Personalization): string {
  const parts: string[] = [];
  if (value.length) parts.push(uiText(`personalization.length.${value.length}`));
  if (value.tone) parts.push(uiText(`personalization.tone.${value.tone}`));
  if (value.aboutUser.trim() !== "") parts.push(uiText("onboarding.ready.aboutAdded"));
  return parts.length > 0 ? parts.join(" · ") : uiText("onboarding.ready.default");
}

function modelText({ model, arrivingModel }: OnboardingSummary): string {
  if (model) {
    return [model.providerName, model.modelName ?? modelLabel(model.model)]
      .filter(Boolean)
      .join(" · ");
  }
  return arrivingModel
    ? uiText("localModels.offer.stillDownloading", { model: arrivingModel })
    : uiText("onboarding.ready.modelNone");
}

export function summaryRows(summary: OnboardingSummary, value: Personalization): SummaryRow[] {
  return [
    {
      step: "model",
      label: uiText("onboarding.ready.model"),
      text: modelText(summary),
      done: summary.model !== null || summary.arrivingModel !== null
    },
    {
      step: "bring",
      label: uiText("onboarding.ready.brought"),
      text: summary.brought
        ? broughtText(summary.brought)
        : uiText("onboarding.ready.connectorsNone"),
      done: summary.brought !== null
    },
    {
      step: "connect",
      label: uiText("onboarding.ready.apps"),
      text: appsText(summary),
      done: summary.connectors.length > 0
    },
    {
      step: "you",
      label: uiText("onboarding.ready.you"),
      text: youText(value),
      done: value.length !== null || value.tone !== null || value.aboutUser.trim() !== ""
    }
  ];
}

/** "Profile, 5 memories and 3 projects from ChatGPT · still learning from 12 chats". */
export function broughtText(brought: BroughtSummary): string {
  const text = uiText("onboarding.ready.broughtText", {
    items: countsLabel(brought),
    app: listOf(brought.apps.map(importAppName))
  });
  return brought.learningChats > 0
    ? `${text} · ${uiText("onboarding.ready.broughtLearning", { count: brought.learningChats })}`
    : text;
}

const TRIES = [
  { surface: "code", glyph: "code", prompt: "onboarding.ready.tryCode" },
  { surface: "chat", glyph: "chats", prompt: "onboarding.ready.tryChat" },
  { surface: "design", glyph: "palette", prompt: "onboarding.ready.tryDesign" }
] as const;

function SummaryList({
  mode,
  rows,
  onChange
}: {
  mode: ThemeMode;
  rows: readonly SummaryRow[];
  onChange: (step: OnboardingStep) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <ul
      style={{
        margin: 0,
        padding: 0,
        display: "flex",
        flexDirection: "column",
        borderRadius: radii.card,
        background: palette.panelBackground,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
      }}
    >
      {rows.map((row, index) => (
        <li key={row.step} style={{ listStyle: "none" }}>
          {index > 0 ? (
            <Divider mode={mode} strength="section" style={{ margin: "0 16px" }} />
          ) : null}
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 16px" }}>
            <span
              aria-hidden="true"
              style={{
                display: "inline-flex",
                width: 14,
                color: row.done
                  ? palette.success
                  : row.step === "model"
                    ? palette.warning
                    : palette.inkMuted
              }}
            >
              {row.done ? (
                <PhosphorGlyph id="check" size={iconSizes.control} />
              ) : row.step === "model" ? (
                <PhosphorGlyph id="warning" size={iconSizes.control} />
              ) : null}
            </span>
            <span
              style={{
                width: 112,
                flexShrink: 0,
                ...sizeStyle("bodySmall"),
                color: palette.inkMuted
              }}
            >
              {row.label}
            </span>
            <span
              style={{
                flex: 1,
                minWidth: 0,
                ...sizeStyle("body", "medium"),
                color: row.step === "model" && !row.done ? palette.warning : palette.ink,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
              title={row.text}
            >
              {row.text}
            </span>
            <Button
              mode={mode}
              variant="ghost"
              size="compact"
              style={{ color: palette.accent }}
              aria-label={`${uiText("onboarding.ready.change")}: ${row.label}`}
              onClick={() => onChange(row.step)}
            >
              {uiText("onboarding.ready.change")}
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function TryCards({
  mode,
  onExit
}: {
  mode: ThemeMode;
  onExit: (exit: OnboardingExit) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h2 style={{ margin: 0, ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}>
        {uiText("onboarding.ready.tryTitle")}
      </h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16 }}>
        {TRIES.map((item) => {
          const prompt = uiText(item.prompt);
          return (
            <button
              key={item.surface}
              type="button"
              className="cx-press"
              onClick={() => onExit({ kind: "space", surface: item.surface, prompt })}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                gap: 8,
                padding: 14,
                textAlign: "start",
                borderRadius: radii.panel,
                border: "none",
                background: palette.panelBackground,
                color: palette.ink,
                boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: tileSizes.lg,
                  height: tileSizes.lg,
                  flexShrink: 0,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: radii.tile,
                  background: withAlpha(palette.accent, 0.12),
                  color: palette.accent
                }}
              >
                <PhosphorGlyph id={item.glyph} size={iconSizes.toolbar} />
              </span>
              <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span style={{ ...sizeStyle("caption", "semibold"), color: palette.accent }}>
                  {uiText(`welcome.spaces.${item.surface}.label`)}
                </span>
                <span
                  style={{
                    ...sizeStyle("bodySmall"),
                    color: palette.ink,
                    display: "-webkit-box",
                    WebkitBoxOrient: "vertical",
                    WebkitLineClamp: 2,
                    overflow: "hidden"
                  }}
                >
                  {prompt}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function ReadyStep({
  mode,
  summary,
  value,
  onChange,
  onExit
}: {
  mode: ThemeMode;
  summary: OnboardingSummary;
  value: Personalization;
  onChange: (step: OnboardingStep) => void;
  onExit: (exit: OnboardingExit) => void;
}): JSX.Element {
  const noModel = summary.model === null;
  return (
    <div
      style={{
        width: "100%",
        maxWidth: READY_COLUMN,
        // Auto margins centre the column in a tall window and, unlike
        // `justify-content: center`, never push its top out of the scroll area.
        margin: "auto",
        display: "flex",
        flexDirection: "column",
        gap: 16
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        <RisoCup mode={mode} size={48} />
        <StepHeading
          mode={mode}
          centered
          title={uiText(noModel ? "onboarding.ready.titleNoModel" : "onboarding.ready.title")}
          subtitle={uiText(
            noModel ? "onboarding.ready.subtitleNoModel" : "onboarding.ready.subtitle"
          )}
        />
      </div>
      <SummaryList mode={mode} rows={summaryRows(summary, value)} onChange={onChange} />
      <TryCards mode={mode} onExit={onExit} />
    </div>
  );
}
