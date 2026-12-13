/** Steps 5 and 6: the shared personalization cards inside the onboarding frame. */

import type { JSX } from "react";
import { type ThemeMode } from "../../ui/theme/tokens.js";
import { AboutYouCard } from "../personalization/AboutYouCard.js";
import { AnswerPreview } from "../personalization/AnswerPreview.js";
import { AnswerStyleCard } from "../personalization/AnswerStyleCard.js";
import { customizePath, personalizationPath } from "../personalization/paths.js";
import type { PersonalizationModel } from "../personalization/use-personalization.js";
import { StepHeading } from "./StepHeading.js";
import { uiText } from "../../i18n/ui-text.js";

export function StyleStep({
  mode,
  model
}: {
  mode: ThemeMode;
  model: PersonalizationModel;
}): JSX.Element {
  return (
    <>
      <StepHeading
        mode={mode}
        title={uiText("onboarding.style.title")}
        subtitle={uiText("onboarding.style.subtitle")}
      />
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start", minHeight: 0 }}>
        <div style={{ flex: "1 1 0", minWidth: 0 }}>
          <AnswerStyleCard mode={mode} model={model} />
        </div>
        <div style={{ flex: "1 1 0", minWidth: 0 }}>
          <AnswerPreview mode={mode} picks={model.value} />
        </div>
      </div>
    </>
  );
}

export function AboutStep({
  mode,
  model
}: {
  mode: ThemeMode;
  model: PersonalizationModel;
}): JSX.Element {
  return (
    <>
      <StepHeading
        mode={mode}
        title={uiText("onboarding.about.title")}
        subtitle={uiText("onboarding.about.subtitle", { where: personalizationPath() })}
      />
      <div style={{ minHeight: 0, overflowY: "auto" }}>
        <AboutYouCard mode={mode} model={model} memoryWhere={customizePath("memory")} />
      </div>
    </>
  );
}
