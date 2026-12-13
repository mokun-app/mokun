/**
 * The agent editor: back link and Save on top, six Settings-style sections
 * (Name · When it runs · What it does · Skills · Allowed when unattended · When it
 * finishes) and the test-run and readiness panels beside them. A test run
 * saves the draft and opens the run chat; imported agents are read-only until
 * "Copy to Mokun". The runtime validates every field again on save.
 */

import type { JSX } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import type { WaitingAnswer } from "../../app/use-agents-commands.js";
import type { SaveOptions } from "../../app/use-agent-write-commands.js";
import type { AgentsResult } from "../../application/agents-api.js";
import type { AgentDraft, AgentHandleIssue } from "../../domain/agent-editor.js";
import { dryRunQuestion } from "../../domain/agent-dry-run-view.js";
import { grantLabelOf, runHasChat } from "../../domain/agent-inbox.js";
import type {
  AgentDidNotRunView,
  AgentModelRef,
  AgentPendingView,
  AgentRunView,
  AgentView,
  AgentWaitingView,
  ModelServingView
} from "../../domain/agents.js";
import type { ModelThinkingView } from "../../domain/model-thinking.js";
import type { AgentCheckView } from "../../domain/agent-templates-wire.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { SettingsSectionHeader } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import type { ProviderModelOption } from "../providers/model-catalog.js";
import { DestinationPage } from "../shell/DestinationPage.js";
import type { TriggerSheetKind } from "./agent-trigger-form.js";
import { AfterCard } from "./AgentAfterCard.js";
import { AgentChangedNotice } from "./AgentChangedNotice.js";
import { AgentCheckCard, CHECK_CARD_ID } from "./AgentCheckCard.js";
import { AgentDidNotRunNote } from "./AgentDidNotRunNote.js";
import { EditorActions, PauseSwitch } from "./AgentEditorActions.js";
import { AgentDryRunPanel, type DryRunAskInput } from "./AgentDryRunPanel.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { NameCard, WhatCard, type CardProps } from "./AgentEditorCards.js";
import { SkillsCard } from "./AgentSkillsCard.js";
import { PermissionEditor } from "./AgentPermissionEditor.js";
import { AgentRunsCard } from "./AgentRunsCard.js";
import { AgentTestPanel } from "./AgentTestPanel.js";
import { AgentPendingNote } from "./AgentPendingNote.js";
import { AgentLinkConsentNote, AgentTrustCard, needsTrust } from "./AgentTrustCard.js";
import { WhenCard } from "./AgentWhenCard.js";
import { EditorDialogs } from "./AgentEditorDialogs.js";
import type { EditorParking } from "./use-agents-workspace.js";
import type { DryRunFlow } from "./use-dry-run-flow.js";
import { useEditorSession, type SheetState } from "./use-editor-session.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface AgentEditorProps {
  mode: ThemeMode;
  draft: AgentDraft;
  /**
   * The saved agent being edited as the runtime last reported it (it follows the listing while the
   * editor is open); null for a new one.
   */
  original: AgentView | null;
  /** Every handle in the catalog. */
  existingNames: readonly string[];
  /** Code tab: schedule and folder triggers are not edited there. */
  triggersHidden: boolean;
  /** The Chat tab: the projects the automation can live in. Absent in the code runtime. */
  homes?: readonly ChatProjectSummary[] | null | undefined;
  modelOptions: ReadonlyArray<ProviderModelOption>;
  appDefaultModel: AgentModelRef | null;
  /** Open the trigger sheet on this kind straight away (a chip or template asked for it). */
  initialSheet?: TriggerSheetKind | undefined;
  /** With `initialSheet`: edit the trigger at this index instead of adding one. */
  initialSheetIndex?: number | undefined;
  /** Put the cursor in the instructions (a template that needs the user's text). */
  focusPrompt?: boolean | undefined;
  /** Put the cursor in the handle (a draft that came without a usable one). */
  focusHandle?: boolean | undefined;
  servingFor: (model: AgentModelRef) => Promise<ModelServingView | null>;
  thinkingFor: (model: AgentModelRef) => Promise<ModelThinkingView | null>;
  /** The runtime lookups of the permission editor and the trigger sheet. */
  services: AgentEditorServices;
  onPickFolder: () => Promise<string | null>;
  /** The Customize pane of MCP connectors ("Connect"). */
  onConnect: () => void;
  openProviders?: (() => void) | undefined;
  onBack: () => void;
  /**
   * Resolve to an error message, null on success. `onSaved` fires once the save went through, with
   * the digest of what was written; `options` makes the save conditional (and hears a refusal).
   */
  onSave: (
    draft: AgentDraft,
    onSaved: (digest?: string) => void,
    options: SaveOptions
  ) => Promise<string | null>;
  /** Saves the draft, then starts a test run. */
  onTestRun: (
    draft: AgentDraft,
    onSaved: (digest?: string) => void,
    options: SaveOptions
  ) => Promise<string | null>;
  /** Saves the draft, then starts a run (a test run when `test`); a failed save starts nothing. */
  onSaveAndRun: (
    draft: AgentDraft,
    test: boolean,
    onSaved: (digest?: string) => void,
    options: SaveOptions
  ) => Promise<string | null>;
  /** Starts a run of the saved agent as it is (a test run when `test`). */
  onRunSaved: (
    agent: Pick<AgentView, "name" | "source" | "projectId"> & { title?: string },
    test: boolean
  ) => Promise<string | null>;
  /** What waits to start for this agent (a trigger that fired, retried later). */
  pending: readonly AgentPendingView[];
  /** The latest occurrence that did not run (shown when nothing waits to start). */
  didNotRun?: AgentDidNotRunView | undefined;
  /** Starts a dry run of the form as it is, saving nothing; resolves to its session id. */
  onDryRun: (draft: AgentDraft) => Promise<AgentsResult<string>>;
  /** The agent as the file has it now (the listing, reloaded); null when it cannot be read. */
  onReload: (agent: AgentView) => Promise<AgentView | null>;
  onDelete: (agent: AgentView) => Promise<string | null>;
  /** The saved agent's recorded runs (the "Runs" panel). */
  loadRuns: (agent: Pick<AgentView, "name" | "source">) => Promise<AgentsResult<AgentRunView[]>>;
  /** Opens a run's chat. */
  onOpenRun: (run: AgentRunView) => Promise<string | null>;
  onSetPaused: (agent: AgentView, paused: boolean) => Promise<string | null>;
  /** "Check now" of a saved agent. */
  onCheck: (agent: AgentView) => Promise<AgentsResult<AgentCheckView>>;
  /** "Trust this agent": resolves to an error message, null on success. */
  onTrust: (agent: AgentView) => Promise<string | null>;
  /** Outside links may start this agent without asking; Revoke takes that back. */
  linkConsent: { allowed: boolean; revoke: () => void };
  /** The draft differs from what was last saved (the page holds a replacing request back). */
  onDirtyChange?: ((dirty: boolean) => void) | undefined;
  /** The handle the draft was saved under (a save makes a new agent exist), null before any save. */
  onSavedHandle?: ((handle: string | null) => void) | undefined;
  /** Runs parked on an ask (`agentsStatus.waiting`): a dry run's question is answered in the editor. */
  waiting: readonly AgentWaitingView[];
  onAnswerWaiting: (waiting: AgentWaitingView, answer: WaitingAnswer) => Promise<string | null>;
  /** The Library page (where a delivered file is listed). */
  onOpenLibrary: () => void;
  /** Keeps the editor's state while another page is shown; absent = it is dropped. */
  parking?: EditorParking | undefined;
  /** Opened from a skipped or blocked result: the readiness check runs on arrival. */
  showCheck?: boolean | undefined;
}

/** The question a dry run of this editor waits on, with its answers ("Run for real" is "once"). */
function dryRunAsk(
  waiting: readonly AgentWaitingView[],
  target: string | null,
  answer: AgentEditorProps["onAnswerWaiting"]
): DryRunAskInput | undefined {
  const entry = dryRunQuestion(waiting, target);
  return entry?.dryRun
    ? {
        waiting: entry,
        ask: entry.dryRun,
        onAnswer: (choice) => answer(entry, choice === "run" ? "once" : "skip")
      }
    : undefined;
}

function ReadOnlyBanner({
  mode,
  source,
  onCopy
}: {
  mode: ThemeMode;
  source: string;
  onCopy: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="note"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: 12,
        borderRadius: radii.card,
        background: palette.panelMuted,
        ...sizeStyle("bodySmall"),
        color: palette.inkSecondary
      }}
    >
      <span>{uiText("agents.editor.readOnly", { source })}</span>
      <Button mode={mode} variant="primary" onClick={onCopy}>
        {uiText("agents.editor.copy")}
      </Button>
    </div>
  );
}

/** The read-only banner of an imported agent and the last failure. */
function EditorNotices({
  mode,
  source,
  error,
  onCopy
}: {
  mode: ThemeMode;
  /** The import source while the agent is read-only; null when it can be edited. */
  source: string | null;
  error: string | null;
  onCopy: () => void;
}): JSX.Element {
  return (
    <>
      {source !== null ? <ReadOnlyBanner mode={mode} source={source} onCopy={onCopy} /> : null}
      {error ? (
        <InlineError mode={mode} size="body">
          {error}
        </InlineError>
      ) : null}
    </>
  );
}

/** The right-hand panels: test and dry run, what the last dry run found, and the readiness check of a saved agent. */
function EditorAside({
  mode,
  ready,
  testing,
  locked,
  dry,
  needsSave,
  addedToForm,
  checkable,
  showCheck,
  labelOf,
  ask,
  onTest,
  onCheck,
  onOpenRun
}: {
  mode: ThemeMode;
  ready: boolean;
  testing: boolean;
  locked: boolean;
  dry: DryRunFlow;
  /** The form has unsaved changes: a test run saves first. */
  needsSave: boolean;
  /** "Allow all" changed the form and it was not saved since. */
  addedToForm: boolean;
  /** Opened from a skipped or blocked result: run the check on arrival. */
  showCheck: boolean;
  /** The saved agent the readiness check applies to; null for a new or imported one. */
  checkable: AgentView | null;
  labelOf: (rule: string) => string;
  /** The dry run's open question about a tool, with its answer. */
  ask: DryRunAskInput | undefined;
  onTest: () => void;
  onCheck: (agent: AgentView) => Promise<AgentsResult<AgentCheckView>>;
  onOpenRun: (run: AgentRunView) => void;
}): JSX.Element {
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "grid", gap: 8 }}>
        <SettingsSectionHeader mode={mode} title={uiText("agents.editor.runPanel")} />
        <AgentTestPanel
          mode={mode}
          disabled={!ready || dry.starting}
          saveFirst={needsSave}
          busy={testing}
          dryBusy={dry.starting}
          onTest={onTest}
          onDryRun={dry.start}
        />
      </div>
      {dry.run || dry.pending ? (
        <AgentDryRunPanel
          mode={mode}
          run={dry.run}
          pending={dry.pending}
          missing={dry.missing}
          labelOf={labelOf}
          locked={locked}
          addedToForm={addedToForm}
          ask={ask}
          onAllowAll={dry.allowAll}
          onReview={dry.review}
          onOpenChat={onOpenRun}
        />
      ) : null}
      {checkable ? (
        <AgentCheckCard mode={mode} agent={checkable} onCheck={onCheck} autoCheck={showCheck} />
      ) : null}
    </div>
  );
}

/** Under the cards: When it finishes, the outside-links note and the recorded runs. */
function EditorTail({
  props,
  lastFile,
  ...cardProps
}: {
  props: AgentEditorProps;
  lastFile: string | undefined;
  mode: ThemeMode;
  draft: AgentDraft;
  edit: (next: Partial<AgentDraft>) => void;
  locked: boolean;
}): JSX.Element {
  const { mode, original } = props;
  return (
    <>
      <AfterCard
        {...cardProps}
        savedNotify={original?.notifyMode}
        lastFile={lastFile}
        onOpenLibrary={props.onOpenLibrary}
      />
      {original && props.linkConsent.allowed ? (
        <AgentLinkConsentNote mode={mode} onRevoke={props.linkConsent.revoke} />
      ) : null}
      {original ? (
        <AgentRunsCard
          mode={mode}
          load={() => props.loadRuns(original)}
          reloadKey={original}
          onOpen={(run) => (runHasChat(run) ? props.onOpenRun(run) : showCheck())}
        />
      ) : null}
    </>
  );
}

/** A skipped or blocked record has no chat: the readiness check is where its cause is looked at. */
function showCheck(): Promise<string | null> {
  document.getElementById(CHECK_CARD_ID)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  return Promise.resolve(null);
}

/** Only the Code tab says what an automation is there; the handle row says how to call it. */
function editorSubtitle(original: AgentView | null, triggersHidden: boolean): string | undefined {
  return !original && triggersHidden ? uiText("agents.editor.subtitleCode") : undefined;
}

/** The pause switch of a saved, editable agent outside the Code tab; null otherwise. */
function editorPause(
  props: AgentEditorProps,
  onError: (message: string | null) => void
): JSX.Element | null {
  const { mode, original } = props;
  if (!original || original.readOnly || props.triggersHidden) return null;
  return (
    <PauseSwitch
      mode={mode}
      agent={original}
      paused={original.paused}
      onSetPaused={props.onSetPaused}
      onError={onError}
    />
  );
}

/** Name, When it runs, What it does, Skills and Allowed when unattended. */
function EditorCards({
  props,
  cardProps,
  handleIssue,
  wording,
  setSheet,
  dry
}: {
  props: AgentEditorProps;
  cardProps: CardProps;
  handleIssue: AgentHandleIssue | null;
  wording: ReturnType<typeof useEditorSession>["wording"];
  setSheet: (sheet: SheetState) => void;
  dry: DryRunFlow;
}): JSX.Element {
  const { mode, draft, edit, locked } = cardProps;
  const { original, triggersHidden } = props;
  return (
    <>
      <NameCard
        {...cardProps}
        handleIssue={handleIssue}
        focusHandle={props.focusHandle}
        homes={props.homes ?? null}
        homeName={original?.homeProjectName}
      />
      <WhenCard
        {...cardProps}
        triggersHidden={triggersHidden}
        wording={wording}
        onEditTrigger={(index) => {
          const trigger = draft.triggers[index];
          if (trigger && trigger.kind !== "opaque") setSheet({ kind: trigger.kind, index });
        }}
        onAddTrigger={() => setSheet({ kind: "schedule", index: null })}
      />
      <WhatCard
        {...cardProps}
        focusPrompt={props.focusPrompt}
        original={original}
        editGrants={props.services.editGrants}
        model={{
          appDefault: props.appDefaultModel,
          options: props.modelOptions,
          servingFor: props.servingFor,
          thinkingFor: props.thinkingFor,
          openProviders: props.openProviders,
          listFlows: props.services.listFlows
        }}
      />
      {draft.mode === "agent" ? (
        <SkillsCard
          mode={mode}
          skills={draft.skills}
          locked={locked}
          listSkills={props.services.listSkills}
          onChange={(skills) => edit({ skills })}
        />
      ) : null}
      <PermissionEditor
        mode={mode}
        grants={draft.grants}
        locked={locked}
        original={original}
        services={props.services}
        highlight={dry.highlight}
        onChange={(grants) => edit({ grants })}
        onPickFolder={props.onPickFolder}
        onConnect={props.onConnect}
        anchorRef={dry.anchorRef}
      />
    </>
  );
}

export function AgentEditor(props: AgentEditorProps): JSX.Element {
  const { mode, original, triggersHidden } = props;
  const {
    draft,
    edit,
    locked,
    setLocked,
    busy,
    error,
    setError,
    sheet,
    setSheet,
    confirmDelete,
    setConfirmDelete,
    confirmDiscard,
    setConfirmDiscard,
    requestBack,
    check,
    ready,
    dirty,
    needsSave,
    saved,
    hint,
    dry,
    wording,
    lastFile,
    run,
    start,
    remove,
    saveTrigger,
    changedOnDisk,
    confirmReload,
    setConfirmReload,
    requestReload,
    reload,
    saveAnyway
  } = useEditorSession(props);

  const cardProps = { mode, draft, edit, locked };
  return (
    <DestinationPage
      mode={mode}
      asideBelowHeader
      title={original ? original.title : uiText("agents.editor.newTitle")}
      subtitle={editorSubtitle(original, triggersHidden)}
      aside={
        <EditorAside
          mode={mode}
          ready={ready}
          testing={busy === "test"}
          locked={locked}
          dry={dry}
          needsSave={needsSave}
          addedToForm={dry.added && dirty}
          checkable={original && !original.readOnly ? original : null}
          showCheck={props.showCheck === true}
          labelOf={(rule) => grantLabelOf(original, rule)}
          ask={dryRunAsk(props.waiting, dry.target, props.onAnswerWaiting)}
          onTest={() => void start("test")}
          onCheck={props.onCheck}
          onOpenRun={(runView) => void props.onOpenRun(runView)}
        />
      }
      actions={
        <EditorActions
          mode={mode}
          pause={editorPause(props, setError)}
          canDelete={original !== null && !original.readOnly}
          busy={busy}
          ready={ready}
          dirty={dirty}
          saved={saved}
          hint={hint}
          canRun={original !== null && !original.readOnly}
          saveFirst={needsSave}
          onRun={() => void start("run")}
          onBack={requestBack}
          onDelete={() => setConfirmDelete(true)}
          onSave={() => void run("save", props.onSave)}
        />
      }
    >
      <EditorNotices
        mode={mode}
        source={locked ? (original?.source ?? "") : null}
        error={error}
        onCopy={() => setLocked(false)}
      />
      {changedOnDisk ? (
        <AgentChangedNotice
          mode={mode}
          busy={busy !== null}
          onReload={requestReload}
          onSaveAnyway={() => void saveAnyway()}
        />
      ) : null}
      <AgentPendingNote mode={mode} pending={props.pending} />
      {props.pending.length === 0 ? (
        <AgentDidNotRunNote
          mode={mode}
          didNotRun={props.didNotRun}
          onCheck={() => void showCheck()}
        />
      ) : null}
      {needsTrust(original) ? (
        <AgentTrustCard
          mode={mode}
          agent={original}
          services={props.services}
          wording={wording}
          onTrust={props.onTrust}
        />
      ) : null}
      <EditorCards
        props={props}
        cardProps={cardProps}
        handleIssue={check.handle}
        wording={wording}
        setSheet={setSheet}
        dry={dry}
      />
      <EditorTail {...cardProps} props={props} lastFile={lastFile} />
      <EditorDialogs
        mode={mode}
        draft={draft}
        original={original}
        sheet={sheet}
        confirmDelete={confirmDelete}
        deleting={busy === "delete"}
        confirmDiscard={confirmDiscard}
        confirmReload={confirmReload}
        onPickFolder={props.onPickFolder}
        previewTrigger={props.services.previewTrigger}
        onSaveTrigger={saveTrigger}
        onCloseSheet={() => setSheet(null)}
        onCancelDelete={() => setConfirmDelete(false)}
        onConfirmDelete={() => void remove()}
        onKeepEditing={() => setConfirmDiscard(false)}
        onDiscard={() => {
          setConfirmDiscard(false);
          props.onBack();
        }}
        onKeepForm={() => setConfirmReload(false)}
        onReload={() => void reload()}
      />
    </DestinationPage>
  );
}
