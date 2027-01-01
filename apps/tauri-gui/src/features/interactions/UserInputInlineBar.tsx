/**
 * Composer-owned ask-user card — Swift `ComposerUserInputBar`: question and
 * reason as Markdown (wrapped code blocks, so a consent question shows every
 * command character) inside their own scroll region, the options as a
 * vertical list (ticked rows plus one send button on a multi-select step) and
 * the own-answer field below it so a tall question never pushes them out of
 * reach, Cancel (Esc) and Send in a closing action row. Kinds without native UI (tree/file/form) fall back to a
 * typed answer with Swift's hint. Cancellations resolve with
 * `cancelled: true` — the runtime owns what that means. A questionnaire of several steps shows "2/3",
 * as "‹ 2/3 ›" in the header: a pick answers the step and moves on, the arrows walk back and forth,
 * and the last question's Send sends every answer; the runtime holds the walk and hands a revisited
 * step its earlier answer.
 */

import type { JSX, ReactNode } from "react";
import { useEffect, useState } from "react";
import type {
  PendingUserInputOption,
  PendingUserInputView
} from "../../application/interaction-store.js";
import {
  multiSelectSubmission,
  restoredAnswer,
  singleChoiceSubmission,
  stepSubmission,
  type UserInputMove,
  type UserInputSubmission
} from "../../application/user-input-submission.js";
import { Button } from "../../ui/primitives/Button.js";
import { IconTile, ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  iconSizes,
  paletteFor,
  proseMatchedSize,
  typeScale,
  type ThemeMode,
  tileSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { MarkdownRenderer } from "../chat/MarkdownRenderer.js";
import { useChatAppearancePrefs } from "../chat/use-chat-appearance-prefs.js";
import {
  KeyHint,
  PERMISSION_ARM_DELAY_MS,
  inlinePromptBodyStyle,
  usePromptShortcuts
} from "./inline-prompt-chrome.js";
import { useDockSection } from "./dock-section.js";
import { uiText } from "../../i18n/ui-text.js";
import { UserInputAnswerRow } from "./UserInputAnswerRow.js";
import { DIGIT_OPTIONS, UserInputOptionList } from "./UserInputOptionList.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface UserInputInlineBarProps {
  mode: ThemeMode;
  prompt: PendingUserInputView;
  busy: boolean;
  error: string | null;
  /** An answer; `move` in a walked questionnaire (next step, or send them all). */
  onSubmit: (submission: UserInputSubmission, move?: UserInputMove) => void;
  onBack: () => void;
  onCancel: () => void;
}

/** Esc cancels, a digit picks its option. */
function useQuestionKeys(
  enabled: boolean,
  prompt: PendingUserInputView,
  showOptions: boolean,
  pick: (option: PendingUserInputOption) => void,
  onCancel: () => void
): void {
  const options = showOptions ? prompt.options.slice(0, DIGIT_OPTIONS) : [];
  usePromptShortcuts(enabled, {
    onEscape: onCancel,
    letters: Object.fromEntries(
      options.map((option, index) => [String(index + 1), () => pick(option)])
    ),
    armDelayMs: PERMISSION_ARM_DELAY_MS,
    armKey: `${prompt.id}-${prompt.stepLabel ?? ""}`
  });
}

/** Question and reason in their own scroll region. */
function QuestionText({
  mode,
  prompt
}: Pick<UserInputInlineBarProps, "mode" | "prompt">): JSX.Element {
  const { chatFontSize } = useChatAppearancePrefs();
  return (
    <div
      aria-label={uiText("interactions.userInput.question")}
      style={{
        maxHeight: "min(40vh, 300px)",
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        gap: 4
      }}
    >
      <MarkdownRenderer
        mode={mode}
        text={prompt.question}
        fontSize={proseMatchedSize(chatFontSize)}
        wrapCodeBlocks={true}
        chrome="ink"
      />
      {prompt.reason ? (
        <MarkdownRenderer
          mode={mode}
          text={prompt.reason}
          fontSize={Math.max(typeScale.caption, chatFontSize - 4)}
          wrapCodeBlocks={true}
          chrome="muted"
        />
      ) : null}
    </div>
  );
}

export function UserInputInlineBar({
  mode,
  prompt,
  busy,
  error,
  onSubmit,
  onBack,
  onCancel
}: UserInputInlineBarProps): JSX.Element {
  const palette = paletteFor(mode);
  const dock = useDockSection();
  const [draft, setDraft] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // Swift resets the field and the ticks when the step or question changes, to the step's earlier
  // answer when the person came back to it.
  const answeredKey = JSON.stringify(prompt.answered ?? null);
  useEffect(() => {
    const restored = restoredAnswer(prompt.answered);
    setDraft(restored.text);
    setSelected(restored.selected);
  }, [prompt.id, prompt.question, prompt.stepLabel, answeredKey]);
  const showOptions = prompt.kind !== "other" && prompt.options.length > 0;
  const multi = showOptions && prompt.multiSelect === true;
  const showFreeform = prompt.kind !== "choice" || prompt.allowFreeform;
  const answer = draft.trim();
  const submission: UserInputSubmission | null = multi
    ? multiSelectSubmission(prompt.options, selected, draft)
    : answer
      ? { answer }
      : null;
  const walk = prompt.walk;
  const step = walk ? stepSubmission(prompt.options, selected, draft, multi) : null;
  const submittable = (walk ? step : submission) !== null && !busy;
  const send = (): void => {
    if (busy) return;
    if (walk) {
      if (step) onSubmit(step, walk.isLast ? "submit" : "next");
    } else if (submission) {
      onSubmit(submission);
    }
  };
  const toggle = (id: string): void =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const choose = (option: PendingUserInputOption): void => {
    if (!walk) {
      onSubmit(singleChoiceSubmission(option));
      return;
    }
    // A pick on an earlier step answers it and moves on, as a click answers a single
    // question; the last step keeps the pick until Send, so it can still change.
    setSelected(new Set([option.id]));
    if (!walk.isLast && !busy) onSubmit(singleChoiceSubmission(option), "next");
  };
  useQuestionKeys(
    !busy && dock.active,
    prompt,
    showOptions,
    multi ? ({ id }) => toggle(id) : choose,
    onCancel
  );

  return (
    <section
      aria-label={uiText("interactions.userInput.cardLabel")}
      style={inlinePromptBodyStyle()}
    >
      <UserInputHeader mode={mode} tabs={dock.tabs}>
        {walk ? (
          <StepStepper
            mode={mode}
            label={prompt.stepLabel ?? ""}
            canBack={!busy && !walk.isFirst}
            canForward={!busy && !walk.isLast && step !== null}
            onBack={onBack}
            onForward={send}
          />
        ) : null}
      </UserInputHeader>
      <QuestionText mode={mode} prompt={prompt} />
      {showOptions ? (
        <UserInputOptionList
          mode={mode}
          options={prompt.options}
          multi={multi}
          selected={selected}
          busy={busy}
          onChoose={choose}
          onToggle={toggle}
        />
      ) : null}
      {prompt.fallbackHint ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {prompt.fallbackHint}
        </span>
      ) : null}
      {showFreeform ? (
        <UserInputAnswerRow
          mode={mode}
          draft={draft}
          placeholder={prompt.placeholder ?? uiText("interactions.userInput.placeholder")}
          busy={busy}
          submittable={submittable}
          onDraft={setDraft}
          onSend={send}
        />
      ) : null}
      {error ? <InlineError mode={mode}>{error}</InlineError> : null}
      <UserInputActions
        mode={mode}
        busy={busy}
        walk={walk}
        submittable={submittable}
        showSend={showFreeform || multi}
        onCancel={onCancel}
        onSend={send}
      />
    </section>
  );
}

/** "Mokun asks", then on the right a questionnaire's "‹ 2/3 ›" and the dock's tabs. */
function UserInputHeader({
  mode,
  tabs,
  children
}: {
  mode: ThemeMode;
  tabs: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 28 }}>
      <IconTile mode={mode} glyph="question" size={tileSizes.xs} glyphSize={iconSizes.caption} />
      <b style={{ ...sizeStyle("bodySmall", "bold"), color: paletteFor(mode).ink }}>
        {uiText("interactions.userInput.asks")}
      </b>
      <span
        style={{ marginInlineStart: "auto", display: "inline-flex", alignItems: "center", gap: 6 }}
      >
        {children}
        {tabs}
      </span>
    </div>
  );
}

interface UserInputActionsProps {
  mode: ThemeMode;
  busy: boolean;
  walk: PendingUserInputView["walk"];
  submittable: boolean;
  /** A single question with a typed or ticked answer has a Send button; a pick-one answers on click. */
  showSend: boolean;
  onCancel: () => void;
  onSend: () => void;
}

/** The closing row: Cancel (Esc), and Send — in a walked questionnaire only on its last question. */
function UserInputActions({
  mode,
  busy,
  walk,
  submittable,
  showSend,
  onCancel,
  onSend
}: UserInputActionsProps): JSX.Element {
  const sendButton = (label: string, ariaLabel: string): JSX.Element => (
    <Button
      mode={mode}
      variant="primary"
      size="medium"
      disabled={!submittable}
      aria-label={ariaLabel}
      onClick={onSend}
    >
      {label}
    </Button>
  );
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <Button
        mode={mode}
        variant="secondary"
        size="medium"
        disabled={busy}
        aria-label={uiText("interactions.userInput.cancel")}
        onClick={onCancel}
      >
        {uiText("interactions.userInput.cancel")}
        <KeyHint>esc</KeyHint>
      </Button>
      <span style={{ flex: 1 }} />
      {walk
        ? walk.isLast
          ? sendButton(
              uiText("interactions.userInput.sendShort"),
              uiText("interactions.userInput.sendAll")
            )
          : null
        : showSend
          ? sendButton(
              uiText("interactions.userInput.sendShort"),
              uiText("interactions.userInput.send")
            )
          : null}
    </div>
  );
}

interface StepStepperProps {
  mode: ThemeMode;
  label: string;
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
}

/**
 * "‹ 2/3 ›" in the card's header: icon-only steps back and forward. Forward records the step's answer
 * and shows the next question; it waits for an answer and stops at the last question, whose Send
 * sends them all.
 */
function StepStepper({
  mode,
  label,
  canBack,
  canForward,
  onBack,
  onForward
}: StepStepperProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
      <ToolbarButton
        mode={mode}
        label={uiText("interactions.userInput.previous")}
        glyph="caret-left"
        size={tileSizes.xs}
        glyphSize={iconSizes.caption}
        disabled={!canBack}
        onClick={onBack}
      />
      <span
        style={{
          ...sizeStyle("caption", "semibold"),
          color: palette.inkSecondary,
          fontVariantNumeric: "tabular-nums"
        }}
      >
        {label}
      </span>
      <ToolbarButton
        mode={mode}
        label={uiText("interactions.userInput.next")}
        glyph="caret-right"
        size={tileSizes.xs}
        glyphSize={iconSizes.caption}
        disabled={!canForward}
        onClick={onForward}
      />
    </span>
  );
}
