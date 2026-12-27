/**
 * Composer — one card in three zones under an optional dock. Dock (only when
 * something waits: a permission ask, a question, an offline notice,
 * errors; the plan as the lowest section) · queued follow-ups (a row at the
 * card's top, closed by a hairline) · context strip
 * (what goes with the message) · field (auto-growing editor) · bar (one row: "+", mode, model & thinking,
 * context ring, dictation, send). The slash palette and `#file` menu float
 * above the card without moving the field. Enter sends, Shift+Enter breaks
 * the line; the draft logic lives in `use-composer-draft.ts`.
 *
 * Which controls a surface shows comes from `composerSurfaceControls`, and a
 * profile (`composer-profile.ts`) can slim them further; dictation is
 * drawn where the platform's capability plane has it and the runtime can transcribe.
 */

import type { ClipboardEvent, JSX } from "react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useComposerModelRequest } from "./use-composer-model-request.js";
import { EMPTY_COMPOSER_QUEUE } from "../../application/composer-queue.js";
import type { AgentView } from "../../domain/agents.js";
import type { TodoItemView } from "../../domain/todo.js";
import { signatureToRetire, visibleTodoPlan } from "../../domain/todo-plan.js";
import { composerSurfaceControls } from "../../domain/composer-affordances.js";
import { typeScale } from "../../ui/theme/tokens.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";
import { clipboardAttachmentFiles } from "./attachment-input.js";
import { ComposerBar } from "./ComposerBar.js";
import { ComposerContextStrip } from "./ComposerContextStrip.js";
import type { ComposerFolderChipProps } from "./ComposerFolderChip.js";
import { ComposerFloatingMenu } from "./ComposerFloatingMenu.js";
import { ComposerDock, type DockSections } from "./ComposerDock.js";
import {
  ComposerErrorNotices,
  ComposerOfflineNotice,
  ComposerProviderNotice,
  type ComposerDockError
} from "./ComposerDockNotices.js";
import { planDockSection } from "./ComposerDockPlan.js";
import { ComposerQueueDock } from "./ComposerQueueList.js";
import { ComposerTextArea } from "./ComposerTextArea.js";
import { proseFaceFor } from "./prose-face.js";
import {
  composerProfileControls,
  profiledSurfaceControls,
  useComposerProfile
} from "./composer-profile.js";
import type { ComposerProps } from "./composer-types.js";
import { useChatAppearancePrefs } from "./use-chat-appearance-prefs.js";
import { useDictationComposer, useDictationFailure } from "./use-dictation-composer.js";
import { useTalkFailure } from "./use-talk-composer.js";
import { useSingleFlight, useStopRequest } from "./use-composer-controls.js";
import { useComposerDraft } from "./use-composer-draft.js";
import { useComposerPickers } from "./use-composer-pickers.js";
import { useComposerReferenceDrop } from "./use-composer-reference-drop.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  dismissUnconfirmed,
  subscribeUnconfirmed,
  unconfirmedDraft,
  unconfirmedSnapshot
} from "../../application/composer-drafts.js";
import "./composer.css";

export type {
  ComposerCapabilities,
  ComposerProps,
  ComposerSendResult,
  SkillCatalogEntry
} from "./composer-types.js";

const NO_AGENTS: ReadonlyArray<AgentView> = [];
const NO_SKILLS: readonly string[] = [];
const NO_TODOS: ReadonlyArray<TodoItemView> = [];

/**
 * Said while the field holds, unchanged, a returned message the runtime may have already: its
 * text and files as they came back.
 */
function useMayHaveArrived(props: ComposerProps, draft: string): ComposerDockError | null {
  useSyncExternalStore(subscribeUnconfirmed, unconfirmedSnapshot);
  const sessionId = props.sessionId ?? null;
  const entry = unconfirmedDraft(sessionId);
  if (!entry || entry.dismissed || props.editing || draft !== entry.field) return null;
  const chips = (props.attachments ?? []).flatMap((chip) => (chip.ipcId ? [chip.ipcId] : []));
  if (chips.length !== entry.attachmentIds.length) return null;
  if (!entry.attachmentIds.every((id) => chips.includes(id))) return null;
  return {
    id: "arrived",
    source: { glyph: "question", label: uiText("composer.errorSend") },
    message: uiText("chat.composer.mayHaveArrived"),
    onDismiss: () => dismissUnconfirmed(sessionId)
  };
}

/** The dock's notice errors: the draft's send failure and the host's outcome note. */
function useDockErrors(
  props: ComposerProps,
  sendError: string | null,
  clearSendError: () => void
): ComposerDockError[] {
  const talkFailure = useTalkFailure();
  const dictationFailure = useDictationFailure();
  const notice = props.notice ?? null;
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);
  useEffect(() => {
    if (notice === null) setDismissedNotice(null);
  }, [notice]);
  const errors: ComposerDockError[] = [];
  if (sendError) {
    errors.push({
      id: "send",
      source: { glyph: "arrow-up", label: uiText("composer.errorSend") },
      message: uiText("chat.composer.draftKept", { error: sendError }),
      onDismiss: clearSendError
    });
  }
  if (talkFailure) {
    errors.push({
      id: "talk",
      source: { glyph: "waveform", label: uiText("talk.button.label") },
      message: talkFailure.message,
      onDismiss: talkFailure.dismiss
    });
  }
  if (dictationFailure) {
    errors.push({
      id: "dictation",
      source: { glyph: "microphone", label: uiText("speech.dictation.title") },
      message: dictationFailure.message,
      onDismiss: dictationFailure.dismiss
    });
  }
  if (notice && notice !== dismissedNotice) {
    errors.push({
      id: "notice",
      source: { glyph: "git-branch", label: uiText("composer.errorGit") },
      message: notice,
      onDismiss: () => {
        setDismissedNotice(notice);
        props.onDismissNotice?.();
      }
    });
  }
  return errors;
}

/** What waits above the card, keyed by `composer-dock.ts` kind. */
function dockSections(
  props: ComposerProps,
  errors: ComposerDockError[],
  plan: ReadonlyArray<TodoItemView>
): DockSections {
  const { mode } = props;
  const sections: DockSections = {};
  if (props.prompts?.permission) {
    sections.permission = {
      tab: { glyph: "lock", label: uiText("composer.dockPermission") },
      body: props.prompts.permission
    };
  }
  if (props.prompts?.userInput) {
    sections.input = {
      tab: { glyph: "chat-text", label: uiText("composer.dockQuestion") },
      body: props.prompts.userInput
    };
  }
  if (!props.ready && !props.asleep) {
    sections.offline = {
      tab: { glyph: "warning", label: uiText("composer.offlineTitle"), compact: true },
      body: <ComposerOfflineNotice mode={mode} />
    };
  }
  if (props.providerHealth === "down") {
    sections.provider = {
      tab: { glyph: "warning", label: uiText("composer.providerDown"), compact: true },
      body: <ComposerProviderNotice mode={mode} />
    };
  }
  if (errors.length > 0) {
    sections.error = {
      tab: {
        glyph: "warning",
        label: uiText("composer.errorsTitle"),
        count: errors.length,
        tone: "danger",
        compact: true
      },
      body: <ComposerErrorNotices mode={mode} errors={errors} />
    };
  }
  if (plan.length > 0) sections.plan = planDockSection(mode, plan, props.railPlanItemId ?? null);
  return sections;
}

/**
 * The plan to show: a finished plan leaves with the user's next message (its
 * signature is remembered at send time), a new or changed one shows again.
 */
function usePlanDock(props: ComposerProps): {
  plan: ReadonlyArray<TodoItemView>;
  send: ComposerProps["onSend"];
} {
  const { todos = NO_TODOS, onSend } = props;
  const [retired, setRetired] = useState<string | null>(null);
  const send: ComposerProps["onSend"] = (...args) => {
    const signature = signatureToRetire(todos);
    if (signature !== null) setRetired(signature);
    return onSend(...args);
  };
  return { plan: visibleTodoPlan(todos, retired), send };
}

/** The context strip's folder chip: only on a surface with a working folder, and only once one is attached. */
function folderChip(
  props: ComposerProps,
  offered: boolean,
  pickFolder: (() => void) | undefined
): ComposerFolderChipProps | null {
  if (!offered || !props.workingFolder) return null;
  const { onClearWorkingFolder } = props;
  return {
    mode: props.mode,
    path: props.workingFolder,
    onShow: props.onShowWorkingFolder,
    onChange: pickFolder,
    onClear: onClearWorkingFolder ? () => void onClearWorkingFolder() : undefined,
    indexProgress: props.folderIndexProgress,
    onSetIndexPaused: props.onSetFolderIndexPaused,
    onOpenFile: props.onOpenFolderFile,
    transcription: props.folderTranscription,
    origin: props.workingFolderOrigin,
    onOpenProjectSettings: props.onOpenProjectSettings
  };
}

function pasteHandler(
  onPasteFiles: ComposerProps["onPasteFiles"]
): (event: ClipboardEvent<HTMLTextAreaElement>) => void {
  return (event) => {
    if (!onPasteFiles) return;
    const files = clipboardAttachmentFiles(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    onPasteFiles(files);
  };
}

function attachmentStripOf(props: ComposerProps) {
  const actions = props.attachmentActions;
  return {
    drafts: props.attachments ?? [],
    onRetry: actions?.retry ?? (() => {}),
    onRemove: actions?.remove ?? (() => {})
  };
}

export function Composer(props: ComposerProps): JSX.Element {
  const {
    mode,
    ready,
    generating,
    onCancel,
    commands = [],
    surface = "code",
    sessionChatMcpServers = [],
    capabilities,
    attachmentsPending = false,
    attachmentsReady = 0,
    sendBlocked = false
  } = props;
  const { chatFontSize } = useChatAppearancePrefs();
  const profileId = useComposerProfile();
  const profile = composerProfileControls(profileId);
  const controls = profiledSurfaceControls(composerSurfaceControls(surface), profileId);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const planDock = usePlanDock(props);
  const model = useComposerModelRequest(props, ready);
  const field = useComposerDraft({
    ...model.draft,
    ready,
    sendBlocked,
    surface,
    commands,
    agents: props.agents ?? NO_AGENTS,
    mcpServers: controls.skillsAndMcp ? sessionChatMcpServers : [],
    attachmentsPending,
    attachmentsReady,
    submitTopic: props.submitTopic ?? null,
    seedDraft: props.seedDraft,
    sessionId: props.sessionId ?? null,
    onSend: planDock.send,
    onSearchFiles: props.onSearchFiles,
    inputRef,
    editing: props.editing
  });
  const dictation = useDictationComposer({
    ready,
    sessionId: props.sessionId ?? null,
    field: { draft: field.draft, update: field.update },
    inputRef
  });
  const pickers = useComposerPickers({
    sessionChatMcpServers,
    onPatchPins: props.onPatchPins,
    onInvokeSkill: field.invokeSkill,
    onLoadSkills: props.onLoadSkills,
    onLoadMcpServers: props.onLoadMcpServers
  });
  const referenceDrop = useComposerReferenceDrop(
    ready && !field.sending,
    field.draft,
    field.update,
    inputRef
  );
  const dockErrors = useDockErrors(props, field.error, field.clearError);
  const arrived = useMayHaveArrived(props, field.draft);
  if (arrived) dockErrors.push(arrived);

  const { stopping, stop } = useStopRequest(generating, onCancel);
  const pickFolder = useSingleFlight(props.onPickWorkingFolder);

  const { slash, mention } = field;

  return (
    <div data-composer-stage style={{ padding: "8px 24px 12px" }}>
      <div className="cx-composer" style={windowAxisColumnStyle(typeScale.composerMaxWidth)}>
        {props.topStrip}
        {props.perch}
        {props.agentCard}
        <ComposerDock mode={mode} sections={dockSections(props, dockErrors, planDock.plan)} />
        {field.draft === "" ? props.suggestions : null}
        <div
          className="cx-composer-card"
          data-reference-drop={referenceDrop.active || undefined}
          {...referenceDrop.dropProps}
        >
          {props.queueActions && (props.queue ?? EMPTY_COMPOSER_QUEUE).length > 0 ? (
            <ComposerQueueDock
              mode={mode}
              queue={props.queue ?? EMPTY_COMPOSER_QUEUE}
              actions={props.queueActions}
            />
          ) : null}
          <ComposerFloatingMenu mode={mode} slash={slash} mention={mention} />
          <ComposerContextStrip
            mode={mode}
            pickers={pickers}
            folder={folderChip(props, controls.workingFolder, pickFolder)}
            projectTag={props.projectTag}
            skillsAndMcp={controls.skillsAndMcp}
            pinsEditable={Boolean(props.onPatchPins)}
            toolDiagnostics={props.toolDiagnostics}
            activeSkillNames={props.activeSkillNames ?? NO_SKILLS}
            onOpenSkills={props.onOpenSkills}
            onOpenMcp={props.onOpenMcp}
            attachments={attachmentStripOf(props)}
            command={field.command}
            editing={props.editing ?? null}
          />
          <ComposerTextArea
            ref={inputRef}
            mode={mode}
            value={field.draft}
            placeholder={
              ready || props.asleep
                ? (props.placeholder ?? profile.placeholder ?? field.placeholder)
                : uiText("chat.composer.connecting")
            }
            fontSize={chatFontSize}
            face={proseFaceFor(surface)}
            disabled={!ready}
            onChange={field.update}
            onKeyDown={field.onKeyDown}
            onPaste={pasteHandler(props.onPasteFiles)}
            highlights={field.highlights}
          />
          <ComposerBar
            props={props}
            controls={controls}
            profile={profile}
            pickers={pickers}
            dictation={capabilities?.dictation.available ? dictation : null}
            pickFolder={pickFolder}
            modelPrompt={model.prompt}
            onInsertCommand={
              commands.length > 0 && field.draft.trim() === ""
                ? () => field.insertTrigger("/")
                : undefined
            }
            onInsertFileReference={props.onSearchFiles ? () => field.insertTrigger("#") : undefined}
            send={{
              generating,
              stopping,
              sendable: field.sendable,
              onSend: () => void field.send(),
              onStop: stop
            }}
          />
        </div>
      </div>
    </div>
  );
}
