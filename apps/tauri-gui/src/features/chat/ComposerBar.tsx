/**
 * The composer's bar — one row at every width, controls in fixed places:
 * "+" and the approval-mode chip on the left; Model · Thinking, the context
 * ring, dictation and send/stop on the right. Narrower cards shorten labels
 * (`composer.css`), they never move a control. A design chat swaps the "+"
 * for a bare attach button, the mode chip for its design-system chip and
 * drops the mic (`composer-profile.ts`). The ring opens the context popover in every profile.
 * The "Speak" button sits between dictation and send where speech can start.
 */

import type { JSX } from "react";
import type { ComposerSurfaceControls } from "../../domain/composer-affordances.js";
import { ComposerAddMenu } from "./ComposerAddMenu.js";
import { ComposerApprovalModePicker } from "./ComposerApprovalMode.js";
import { ComposerBarButton } from "./ComposerBarButton.js";
import { ComposerContextButton } from "./ComposerContextButton.js";
import { ComposerDictationButton } from "./ComposerDictationButton.js";
import { ComposerModelThinkingPicker } from "./ComposerModelThinkingPicker.js";
import { ComposerSendButton } from "./ComposerSendButton.js";
import { ComposerTalk } from "./ComposerTalkButton.js";
import { contextMeterInput } from "./ContextMeter.js";
import type { ComposerProfileControls } from "./composer-profile.js";
import type { ComposerProps } from "./composer-types.js";
import type { DictationComposer } from "./use-dictation-composer.js";
import type { ComposerPickers } from "./use-composer-pickers.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ComposerBarProps {
  props: ComposerProps;
  /** Surface controls already narrowed by the profile. */
  controls: ComposerSurfaceControls;
  profile: ComposerProfileControls;
  pickers: ComposerPickers;
  /** The dictation control's state; null where the surface or the platform has none. */
  dictation: DictationComposer | null;
  /** Single-flight folder pick; absent when the host cannot pick one. */
  pickFolder: (() => void) | undefined;
  /** No model selected: the chip invites a choice; each request opens the picker. */
  modelPrompt: { missing: boolean; openRequest: number };
  onInsertCommand: (() => void) | undefined;
  onInsertFileReference: (() => void) | undefined;
  send: {
    generating: boolean;
    stopping: boolean;
    sendable: boolean;
    onSend: () => void;
    onStop: () => void;
  };
}

export function ComposerBar({
  props,
  controls,
  profile,
  pickers,
  dictation,
  pickFolder,
  modelPrompt,
  onInsertCommand,
  onInsertFileReference,
  send
}: ComposerBarProps): JSX.Element {
  const { mode } = props;
  const variants = props.thinkingVariants ?? [];
  // Where a chat may hold a working folder, the mode exists only once one is attached:
  // without one the chat writes only its own deliverables.
  const actsOnFiles = !controls.workingFolder || Boolean(props.workingFolder);
  const approval =
    profile.approvalMode && actsOnFiles && props.onSetApprovalMode && props.approvalMode
      ? { value: props.approvalMode, set: props.onSetApprovalMode }
      : null;
  // The palette's `/compact` control: the runtime queues it until a running turn ends.
  const compact = () => {
    const commandHint = props.commands?.find((command) => command.id === "compact");
    void props.onSend("/compact", commandHint ? { commandHint } : undefined);
  };
  return (
    <div className="cx-composer-bar">
      {profile.addEntry === "attach" ? (
        <ComposerBarButton
          mode={mode}
          glyph="paperclip"
          help={uiText("chat.composer.attachFile")}
          onClick={props.onAttach}
        />
      ) : (
        <ComposerAddMenu
          mode={mode}
          pickers={pickers}
          workingFolderEnabled={controls.workingFolder}
          workingFolder={props.workingFolder}
          skillsAndMcp={controls.skillsAndMcp}
          pinsEditable={Boolean(props.onPatchPins)}
          toolDiagnostics={props.toolDiagnostics}
          onAttach={props.onAttach}
          onPickWorkingFolder={props.onPickWorkingFolder ? pickFolder : undefined}
          onInsertCommand={onInsertCommand}
          onInsertFileReference={onInsertFileReference}
          onOpenSkills={props.onOpenSkills}
          onOpenMcp={props.onOpenMcp}
        />
      )}
      {approval ? (
        <ComposerApprovalModePicker
          mode={mode}
          approvalMode={approval.value}
          onSelect={(next) => void approval.set(next)}
        />
      ) : null}
      {props.modeSlot}
      <span className="cx-composer-bar-gap" />
      <ComposerModelThinkingPicker
        mode={mode}
        activeModel={props.activeModel}
        activeProvider={props.activeProvider}
        availableModels={props.availableModels}
        modelOptions={props.modelOptions}
        onSelectModel={props.onSelectModel}
        onOpenProviders={props.onOpenProviders}
        modelMissing={modelPrompt.missing}
        openRequest={modelPrompt.openRequest}
        thinking={
          controls.thinking && profile.thinking
            ? {
                variants,
                mode: props.thinkingMode ?? null,
                onSelect: props.onSelectThinkingMode
              }
            : undefined
        }
      />
      {profile.sessionMeter ? (
        <ComposerContextButton
          mode={mode}
          meter={contextMeterInput(props)}
          showTokenCounts={props.showTokenCounts ?? true}
          taskBudget={props.taskBudget}
          usageLedger={props.usageLedger}
          contextBreakdown={props.contextBreakdown ?? null}
          cacheHitRatio={props.cacheHitRatio ?? null}
          generating={props.generating}
          onCompact={compact}
        />
      ) : null}
      {profile.dictation && dictation ? (
        <ComposerDictationButton
          mode={mode}
          stage={dictation.stage}
          startedAt={dictation.startedAt}
          unavailableReason={dictation.reason}
          onToggle={dictation.toggle}
        />
      ) : null}
      <ComposerTalk mode={mode} ready={props.ready} sessionId={props.sessionId ?? null} />
      <ComposerSendButton
        mode={mode}
        generating={send.generating}
        stopping={send.stopping}
        sendable={send.sendable}
        connected={props.ready}
        onSend={send.onSend}
        onStop={send.onStop}
      />
    </div>
  );
}
