/**
 * First-run onboarding: eight skippable steps over the window light, full
 * window. It owns step order and the picks the summary reads back; every
 * step's IO comes in through `OnboardingDeps`, and its way out
 * (`OnboardingExit`) is the host's to act on.
 */

import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import { SurfaceTransition } from "../shell/SurfaceTransition.js";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";
import { groundBackdrop, opacity, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { usePersonalization } from "../personalization/use-personalization.js";
import { mergeBrought } from "../import/import-brought.js";
import type { ImportKept } from "../import/use-import-flow.js";
import { BringStep } from "./BringStep.js";
import { ConnectorsStep } from "./ConnectorsStep.js";
import { ModelStep } from "./ModelStep.js";
import {
  OnboardingFooter,
  OnboardingHeader,
  OnboardingRuntimeNotice,
  type OnboardingLink
} from "./OnboardingChrome.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import {
  EMPTY_SUMMARY,
  stepAfter,
  stepBefore,
  type OnboardingExit,
  type OnboardingStep,
  type OnboardingSummary
} from "./onboarding-steps.js";
import { ReadyStep } from "./ReadyStep.js";
import { ToolsStep } from "./ToolsStep.js";
import { readDisabledTools } from "../../domain/active-tools.js";
import { AboutStep, StyleStep } from "./StyleAboutSteps.js";
import { WelcomeStep } from "./WelcomeStep.js";

export interface OnboardingViewProps {
  mode: ThemeMode;
  deps: OnboardingDeps;
  onFinish: (exit: OnboardingExit) => void;
  initialStep?: OnboardingStep;
  /** Whether the runtime answers yet; the steps that talk to it wait on it. */
  link?: OnboardingLink;
  onRetry?: () => void;
}

/** The steps whose controls read or write through the runtime. */
const RUNTIME_STEPS: ReadonlySet<OnboardingStep> = new Set([
  "model",
  "bring",
  "connectors",
  "tools",
  "style",
  "about"
]);

export function OnboardingView({
  mode,
  deps,
  onFinish,
  initialStep = "welcome",
  link = "ready",
  onRetry = () => undefined
}: OnboardingViewProps): JSX.Element {
  const palette = paletteFor(mode);
  const [step, setStep] = useState<OnboardingStep>(initialStep);
  const [summary, setSummary] = useState<OnboardingSummary>(EMPTY_SUMMARY);
  const personalization = usePersonalization(deps.settings);

  const onModelChosen = useCallback(
    (provider: string, model: string) =>
      setSummary((current) => ({ ...current, model: { provider, model } })),
    []
  );
  const onConnected = useCallback(
    (connectors: string[]) => setSummary((current) => ({ ...current, connectors })),
    []
  );

  const reloadPersonalization = personalization.reload;
  // An import wrote the profile and style behind the personalization hook's back.
  const onBrought = useCallback(
    (kept: ImportKept) => {
      setSummary((current) => ({ ...current, brought: mergeBrought(current.brought, kept) }));
      reloadPersonalization();
      if (!kept.more) setStep(stepAfter("bring"));
    },
    [reloadPersonalization]
  );

  const onDisabledTools = useCallback(
    (disabledTools: string[]) => setSummary((current) => ({ ...current, disabledTools })),
    []
  );
  // The summary reports switched-off tools even when the tools step is skipped.
  const loadSettings = deps.settings.load;
  useEffect(() => {
    let cancelled = false;
    void loadSettings()
      .then((settings) => {
        if (!cancelled) onDisabledTools(readDisabledTools(settings));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [loadSettings, onDisabledTools]);

  const body = ((): JSX.Element => {
    switch (step) {
      case "welcome":
        return <WelcomeStep mode={mode} onStart={() => setStep("model")} />;
      case "model":
        return <ModelStep mode={mode} deps={deps} onChosen={onModelChosen} />;
      case "bring":
        return <BringStep mode={mode} deps={deps} chosenModel={summary.model} onKept={onBrought} />;
      case "connectors":
        return <ConnectorsStep mode={mode} deps={deps} onConnected={onConnected} />;
      case "tools":
        return (
          <ToolsStep
            mode={mode}
            deps={deps}
            disabled={summary.disabledTools}
            onDisabledChange={onDisabledTools}
          />
        );
      case "style":
        return <StyleStep mode={mode} model={personalization} />;
      case "about":
        return <AboutStep mode={mode} model={personalization} />;
      case "ready":
        return (
          <ReadyStep
            mode={mode}
            summary={summary}
            value={personalization.value}
            onChange={setStep}
            onExit={onFinish}
          />
        );
    }
  })();

  const needsRuntime = RUNTIME_STEPS.has(step);
  return (
    <div
      style={{
        height: "100vh",
        boxSizing: "border-box",
        paddingTop: SHELL_METRICS.titlebarHeight,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        ...groundBackdrop(mode),
        color: palette.ink
      }}
    >
      <OnboardingHeader
        mode={mode}
        step={step}
        onSkip={() => setStep(step === "welcome" ? "ready" : stepAfter(step))}
      />
      <SurfaceTransition transitionKey={step}>
        <main
          style={{
            flex: 1,
            minHeight: 0,
            // A step taller than a small window scrolls here; otherwise focusing
            // its button scrolls the whole document under the window controls.
            overflowY: "auto",
            width: "100%",
            maxWidth: 920,
            margin: "0 auto",
            boxSizing: "border-box",
            padding: "8px 32px 16px",
            display: "flex",
            flexDirection: "column",
            gap: 24
          }}
        >
          {needsRuntime ? (
            <OnboardingRuntimeNotice mode={mode} link={link} onRetry={onRetry} />
          ) : null}
          {needsRuntime && link !== "ready" ? (
            <div inert aria-hidden="true" style={{ opacity: opacity.dimmed }}>
              {body}
            </div>
          ) : (
            body
          )}
        </main>
      </SurfaceTransition>
      <OnboardingFooter
        mode={mode}
        step={step}
        onBack={() => setStep(stepBefore(step))}
        onContinue={() => setStep(stepAfter(step))}
      />
    </div>
  );
}
