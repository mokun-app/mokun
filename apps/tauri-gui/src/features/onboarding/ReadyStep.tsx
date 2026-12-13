/** Step 7: what Mokun will use (with Change links) and three prompts to start with. */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import type { Personalization } from "../../domain/personalization.js";
import { countsLabel, importAppName, listOf } from "../import/import-labels.js";
import type { BroughtSummary } from "../import/import-brought.js";
import { modelLabel } from "./model-label.js";
import type { OnboardingExit, OnboardingStep, OnboardingSummary } from "./onboarding-steps.js";
import { StepHeading } from "./StepHeading.js";
import { uiText } from "../../i18n/ui-text.js";

/** @provenance design — how many connector names the summary spells out before "+N". */
const MAX_NAMES = 3;

export function summaryRows(
  summary: OnboardingSummary,
  value: Personalization
): Array<{ step: OnboardingStep; label: string; text: string; done: boolean }> {
  const names = summary.connectors.slice(0, MAX_NAMES).join(", ");
  const extra = summary.connectors.length - MAX_NAMES;
  const style: string[] = [];
  if (value.length) style.push(uiText(`personalization.length.${value.length}`));
  if (value.tone) style.push(uiText(`personalization.tone.${value.tone}`));
  const written = value.aboutUser.trim() !== "" || value.responseInstructions.trim() !== "";
  const about: string[] = [
    uiText(written ? "onboarding.ready.aboutSome" : "onboarding.ready.aboutNone")
  ];
  if (value.memory) about.push(uiText("onboarding.ready.memoryOn"));
  return [
    {
      step: "model",
      label: uiText("onboarding.ready.model"),
      text: summary.model ? modelLabel(summary.model.model) : uiText("onboarding.ready.modelNone"),
      done: summary.model !== null
    },
    ...(summary.brought
      ? [
          {
            step: "bring" as const,
            label: uiText("onboarding.ready.brought"),
            text: broughtText(summary.brought),
            done: true
          }
        ]
      : []),
    {
      step: "connectors",
      label: uiText("onboarding.ready.connectors"),
      text:
        summary.connectors.length === 0
          ? uiText("onboarding.ready.connectorsNone")
          : extra > 0
            ? uiText("onboarding.ready.connectorsMore", { names, extra })
            : names,
      done: summary.connectors.length > 0
    },
    {
      step: "tools",
      label: uiText("onboarding.ready.tools"),
      text:
        summary.disabledTools.length === 0
          ? uiText("onboarding.ready.toolsAllOn")
          : uiText("onboarding.ready.toolsOff", { count: summary.disabledTools.length }),
      done: true
    },
    {
      step: "style",
      label: uiText("onboarding.ready.style"),
      text: style.length > 0 ? style.join(" · ") : uiText("onboarding.ready.styleDefault"),
      done: style.length > 0
    },
    {
      step: "about",
      label: uiText("onboarding.ready.about"),
      text: about.join(" · "),
      done: written || value.memory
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
  summary,
  value,
  onChange
}: {
  mode: ThemeMode;
  summary: OnboardingSummary;
  value: Personalization;
  onChange: (step: OnboardingStep) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <ul
      style={{
        width: "100%",
        margin: 0,
        padding: 0,
        display: "flex",
        flexDirection: "column",
        borderRadius: radii.card,
        background: palette.panelBackground,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
      }}
    >
      {summaryRows(summary, value).map((row, index) => (
        <li
          key={row.step}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "12px 16px",
            listStyle: "none",
            borderTop: index > 0 ? `1px solid ${withAlpha(palette.borderSoft, 0.75)}` : "none"
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 24,
              height: 24,
              borderRadius: "50%",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              background: row.done
                ? palette.success
                : row.step === "model"
                  ? palette.warningSoft
                  : palette.borderSoft,
              color: row.done ? palette.panelBackground : palette.warning
            }}
          >
            {row.done ? (
              <PhosphorGlyph id="check" size={iconSizes.caption} />
            ) : row.step === "model" ? (
              <PhosphorGlyph id="warning" size={iconSizes.caption} />
            ) : null}
          </span>
          <span
            style={{
              width: 120,
              ...sizeStyle("bodySmall", "semibold"),
              color: palette.inkSecondary
            }}
          >
            {row.label}
          </span>
          <span
            style={{
              flex: 1,
              minWidth: 0,
              ...sizeStyle("body"),
              color: row.done
                ? palette.ink
                : row.step === "model"
                  ? palette.warning
                  : palette.inkMuted
            }}
          >
            {row.text}
          </span>
          <Button
            mode={mode}
            variant="ghost"
            size="compact"
            aria-label={`${uiText("onboarding.ready.change")}: ${row.label}`}
            onClick={() => onChange(row.step)}
          >
            {uiText("onboarding.ready.change")}
          </Button>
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
    <section style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
      <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}>
        {uiText("onboarding.ready.tryTitle")}
      </span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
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
                gap: 6,
                padding: 16,
                textAlign: "start",
                borderRadius: radii.card,
                border: "none",
                background: palette.panelBackground,
                color: palette.ink,
                boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
              }}
            >
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  color: palette.accent
                }}
              >
                <PhosphorGlyph id={item.glyph} size={iconSizes.toolbar} />
                <span style={{ ...sizeStyle("sectionTitle", "semibold") }}>
                  {uiText(`welcome.spaces.${item.surface}.label`)}
                </span>
              </span>
              <span
                style={{ ...sizeStyle("bodySmall"), lineHeight: 1.45, color: palette.inkSecondary }}
              >
                {prompt}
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
        flex: 1,
        display: "flex",
        flexDirection: "column",
        gap: 28,
        width: "100%",
        maxWidth: 720,
        alignSelf: "center",
        minHeight: 0,
        overflowY: "auto"
      }}
    >
      <StepHeading
        mode={mode}
        title={uiText(noModel ? "onboarding.ready.titleNoModel" : "onboarding.ready.title")}
        subtitle={uiText(
          noModel ? "onboarding.ready.subtitleNoModel" : "onboarding.ready.subtitle"
        )}
      />
      <SummaryList mode={mode} summary={summary} value={value} onChange={onChange} />
      <TryCards mode={mode} onExit={onExit} />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          flexShrink: 0
        }}
      >
        {noModel ? (
          <Button mode={mode} variant="primary" size="hero" onClick={() => onChange("model")}>
            {uiText("onboarding.ready.addModel")}
          </Button>
        ) : null}
        <Button
          mode={mode}
          variant={noModel ? "secondary" : "primary"}
          size="hero"
          onClick={() => onExit({ kind: "welcome" })}
        >
          {uiText("onboarding.ready.open")}
        </Button>
      </div>
    </div>
  );
}
