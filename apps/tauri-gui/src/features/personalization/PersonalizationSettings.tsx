/**
 * Settings › Personalization: the same answer-style and "About you" cards as
 * onboarding steps 4 and 5 (one implementation, two hosts), plus the sample
 * answer under the style card.
 */

import type { JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsNote } from "../settings/settings-controls.js";
import { AboutYouCard } from "./AboutYouCard.js";
import { AnswerPreview } from "./AnswerPreview.js";
import { AnswerStyleCard } from "./AnswerStyleCard.js";
import { customizePath } from "./paths.js";
import { usePersonalization, type PersonalizationActions } from "./use-personalization.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export function PersonalizationSettings({
  mode,
  actions
}: {
  mode: ThemeMode;
  actions: PersonalizationActions;
}): JSX.Element {
  const model = usePersonalization(actions);
  const { value } = model;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24, minWidth: 0 }}>
      {model.error ? <InlineError mode={mode}>{model.error}</InlineError> : null}
      {!model.loading && !model.supported ? (
        <SettingsNote mode={mode}>{uiText("personalization.unsupported")}</SettingsNote>
      ) : null}
      <AnswerStyleCard mode={mode} model={model} />
      <AnswerPreview mode={mode} picks={value} language={value.language} />
      <AboutYouCard mode={mode} model={model} memoryWhere={customizePath("memory")} />
    </div>
  );
}
