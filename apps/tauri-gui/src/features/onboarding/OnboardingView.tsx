/**
 * First-run onboarding: seven skippable steps in a fixed window — the named
 * step strip on top, the step, and a footer bar with Back, a hint and the
 * step's one button. It owns step order and the picks the summary reads
 * back; every step's IO comes in through `OnboardingDeps`, and its way out
 * (`OnboardingExit`) is the host's to act on.
 */

import type { JSX, RefObject } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SurfaceTransition } from "../shell/SurfaceTransition.js";
import { groundBackdrop, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { useUiPlatform } from "../../ui/ui-platform.js";
import { uiText } from "../../i18n/ui-text.js";
import { usePersonalization } from "../personalization/use-personalization.js";
import { mergeBrought } from "../import/import-brought.js";
import type { ImportKept } from "../import/use-import-flow.js";
import { onboardingKeyText, useKeyStoreName, type KeyStore } from "../providers/key-store-text.js";
import { BringStep } from "./BringStep.js";
import { ConnectStep } from "./ConnectStep.js";
import { ModelStep } from "./ModelStep.js";
import { StepFrame, type FooterAction, type OnboardingLink } from "./OnboardingChrome.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import {
  EMPTY_SUMMARY,
  stepAfter,
  stepBefore,
  stepSatisfied,
  type ChosenModel,
  type OnboardingExit,
  type OnboardingStep,
  type OnboardingSummary
} from "./onboarding-steps.js";
import { ReadyStep } from "./ReadyStep.js";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import type { LocalEngineStatus } from "../../domain/local-engine.js";
import { useLargeTools } from "./use-large-tools.js";
import { useOnboardingEngine } from "./use-onboarding-engine.js";
import { TerminalStep } from "./TerminalStep.js";
import { WelcomeStep } from "./WelcomeStep.js";
import { YouStep } from "./YouStep.js";

export interface OnboardingViewProps {
  mode: ThemeMode;
  deps: OnboardingDeps;
  onFinish: (exit: OnboardingExit) => void;
  initialStep?: OnboardingStep;
  /** What was picked before the view opened (previews and tests); nothing by default. */
  initialPicks?: OnboardingPicks;
  /** Whether the runtime answers yet; the steps that talk to it wait on it. */
  link?: OnboardingLink;
  onRetry?: () => void;
  /** Runtime `localEngine`; null without Mokun's own engine. */
  localEngine?: LocalEngineStatus | null;
  /** Runtime `connectedProviders`: a change means the settings moved. */
  connectedProviders?: ReadonlyArray<ConnectedProviderRow> | null;
}

/** The picks the summary reads back; the rest of it is derived. */
export type OnboardingPicks = Pick<OnboardingSummary, "model" | "connectors" | "brought">;

/** The steps whose controls read or write through the runtime. */
const RUNTIME_STEPS: ReadonlySet<OnboardingStep> = new Set(["model", "bring", "connect", "you"]);

/** The footer's hint of a step and whether a lock glyph goes with it. */
function footerHint(step: OnboardingStep, store: KeyStore): { text: string; lock: boolean } | null {
  switch (step) {
    case "model":
      return { text: onboardingKeyText(store), lock: true };
    case "bring":
      return { text: uiText("onboarding.bring.hint"), lock: true };
    case "connect":
      return { text: uiText("onboarding.connect.hint"), lock: false };
    case "you":
      return { text: uiText("onboarding.you.hint"), lock: true };
    case "welcome":
    case "terminal":
    case "ready":
      return null;
  }
}

/** Return takes the primary button while focus rests on the window rather than on a control. */
function useReturnKey(root: RefObject<HTMLElement | null>, action: (() => void) | null): void {
  useEffect(() => {
    if (!action) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target;
      if (event.key !== "Enter" || event.defaultPrevented || !(target instanceof Node)) return;
      if (target === document.body || target.contains(root.current)) action();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [root, action]);
}

export function OnboardingView({
  mode,
  deps,
  onFinish,
  initialStep = "welcome",
  initialPicks = EMPTY_SUMMARY,
  link = "ready",
  onRetry = () => undefined,
  localEngine = null,
  connectedProviders = null
}: OnboardingViewProps): JSX.Element {
  const palette = paletteFor(mode);
  const platform = useUiPlatform();
  const root = useRef<HTMLDivElement | null>(null);
  const [step, setStep] = useState<OnboardingStep>(initialStep);
  const [picks, setPicks] = useState<OnboardingPicks>(initialPicks);
  const personalization = usePersonalization(deps.settings);
  const tools = useLargeTools(deps, link === "ready");
  const engine = useOnboardingEngine(deps, localEngine, connectedProviders, link === "ready");
  const { arrivingModel, chosen: localModel, refresh: refreshEngine } = engine;
  const summary = useMemo<OnboardingSummary>(
    () => ({
      ...picks,
      model: picks.model ?? localModel,
      arrivingModel,
      largeToolsOff: tools.off,
      toolsChanged: tools.changed
    }),
    [picks, localModel, arrivingModel, tools.off, tools.changed]
  );

  const onModelChosen = useCallback(
    (model: ChosenModel) => {
      setPicks((current) => ({ ...current, model }));
      refreshEngine();
    },
    [refreshEngine]
  );
  const onConnected = useCallback(
    (connectors: string[]) => setPicks((current) => ({ ...current, connectors })),
    []
  );

  const reloadPersonalization = personalization.reload;
  // An import wrote the profile and style behind the personalization hook's back.
  const onBrought = useCallback(
    (kept: ImportKept) => {
      setPicks((current) => ({ ...current, brought: mergeBrought(current.brought, kept) }));
      reloadPersonalization();
      if (!kept.more) setStep(stepAfter("bring"));
    },
    [reloadPersonalization]
  );

  const satisfied = stepSatisfied(step, summary, personalization.value);
  const next = (): void => setStep(stepAfter(step));
  const action: FooterAction =
    step === "ready"
      ? {
          label: uiText("onboarding.ready.open"),
          primary: true,
          onClick: () => onFinish({ kind: "welcome" })
        }
      : {
          label: uiText(satisfied ? "onboarding.continue" : "onboarding.skipStep"),
          primary: satisfied,
          onClick: next
        };

  useReturnKey(root, step !== "welcome" && action.primary ? action.onClick : null);

  const body = ((): JSX.Element => {
    switch (step) {
      case "welcome":
        return <WelcomeStep mode={mode} onStart={next} onSkip={() => setStep("ready")} />;
      case "model":
        return <ModelStep mode={mode} deps={deps} engine={engine} onChosen={onModelChosen} />;
      case "bring":
        return <BringStep mode={mode} deps={deps} chosenModel={summary.model} onKept={onBrought} />;
      case "connect":
        return <ConnectStep mode={mode} deps={deps} tools={tools} onConnected={onConnected} />;
      case "you":
        return <YouStep mode={mode} model={personalization} />;
      case "terminal":
        return <TerminalStep mode={mode} deps={deps} link={link} />;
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

  const hint = footerHint(step, useKeyStoreName(platform, deps.setup.credentials, picks));
  return (
    <div
      ref={root}
      style={{
        height: "100vh",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        ...groundBackdrop(mode),
        color: palette.ink
      }}
    >
      {step === "welcome" ? (
        <SurfaceTransition transitionKey={step}>{body}</SurfaceTransition>
      ) : (
        <StepFrame
          mode={mode}
          step={step}
          link={RUNTIME_STEPS.has(step) ? link : "ready"}
          onRetry={onRetry}
          footer={{
            hint: hint?.text ?? null,
            lock: hint?.lock ?? false,
            action,
            onBack: () => setStep(stepBefore(step))
          }}
        >
          {body}
        </StepFrame>
      )}
    </div>
  );
}
