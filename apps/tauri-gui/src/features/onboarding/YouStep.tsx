/** Step 5: name, answer length and tone, and what Mokun should know — with the live preview beside them. */

import type { JSX, ReactNode } from "react";
import { useId } from "react";
import {
  ANSWER_LENGTHS,
  ANSWER_TONES,
  PREFERRED_NAME_LIMIT,
  type AnswerLength,
  type AnswerTone
} from "../../domain/personalization.js";
import { uiText } from "../../i18n/ui-text.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { ScrollArea } from "../../ui/primitives/ScrollArea.js";
import { paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { TextBlock } from "../personalization/AboutYouCard.js";
import { AnswerPreview } from "../personalization/AnswerPreview.js";
import type { PersonalizationModel } from "../personalization/use-personalization.js";
import { StepHeading } from "./StepHeading.js";

function Field({
  mode,
  label,
  htmlFor,
  children
}: {
  mode: ThemeMode;
  label: string;
  htmlFor?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <label
        htmlFor={htmlFor}
        style={{ ...sizeStyle("body", "medium"), color: paletteFor(mode).ink }}
      >
        {label}
      </label>
      {children}
    </div>
  );
}

/** The sample outgrows the column: it scrolls in a card as tall as the fields beside it. */
function SampleCard({
  mode,
  value
}: {
  mode: ThemeMode;
  value: PersonalizationModel["value"];
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ position: "relative", alignSelf: "stretch", minHeight: 0 }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          borderRadius: radii.card,
          background: palette.panelBackground,
          boxShadow: `inset 0 0 0 1px ${palette.borderSoft}`
        }}
      >
        <ScrollArea>
          <AnswerPreview mode={mode} picks={value} framed={false} />
        </ScrollArea>
      </div>
    </div>
  );
}

export function YouStep({
  mode,
  model
}: {
  mode: ThemeMode;
  model: PersonalizationModel;
}): JSX.Element {
  const { value, update } = model;
  const nameId = useId();
  const pick = <T extends string>(
    label: string,
    values: readonly T[],
    titleOf: (entry: T) => string,
    current: T | null,
    onPick: (entry: T) => void
  ): JSX.Element => (
    <Field mode={mode} label={label}>
      <SegmentedControl
        mode={mode}
        label={label}
        fill
        // Without a reported pick nothing is highlighted: the client invents no default.
        value={current}
        onChange={onPick}
        segments={values.map((entry) => ({
          value: entry,
          label: titleOf(entry),
          title: titleOf(entry)
        }))}
      />
    </Field>
  );
  return (
    <>
      <StepHeading
        mode={mode}
        title={uiText("onboarding.you.title")}
        subtitle={uiText("onboarding.you.subtitle")}
      />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.25fr) minmax(0, 1fr)",
          gap: 24,
          alignItems: "stretch",
          // Fills the step down to the footer, so the preview card beside the fields gets that height.
          flex: 1,
          minHeight: 0
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          <Field mode={mode} label={uiText("personalization.preferredName.label")} htmlFor={nameId}>
            <TextField
              mode={mode}
              id={nameId}
              fluid
              maxLength={PREFERRED_NAME_LIMIT}
              placeholder={uiText("personalization.preferredName.placeholder")}
              value={value.preferredName}
              onChange={(event) =>
                update({ preferredName: event.target.value }, { debounce: true })
              }
            />
          </Field>
          <div
            style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14 }}
          >
            {pick<AnswerLength>(
              uiText("personalization.length.label"),
              ANSWER_LENGTHS,
              (entry) => uiText(`personalization.length.${entry}`),
              value.length,
              (length) => update({ length })
            )}
            {pick<AnswerTone>(
              uiText("personalization.tone.label"),
              ANSWER_TONES,
              (entry) => uiText(`personalization.tone.${entry}`),
              value.tone,
              (tone) => update({ tone })
            )}
          </div>
          <TextBlock
            mode={mode}
            label={uiText("personalization.aboutUser.label")}
            placeholder={uiText("personalization.aboutUser.placeholder")}
            value={value.aboutUser}
            chips={["role", "tools", "languages"]}
            onChange={(aboutUser) => update({ aboutUser }, { debounce: true })}
          />
        </div>
        <SampleCard mode={mode} value={value} />
      </div>
    </>
  );
}
