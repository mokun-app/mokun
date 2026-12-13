/**
 * Agents — a destination page (sidebar row "Agents" in the Chat and the Code
 * tab): a describe field with trigger chips that only pre-fill the editor,
 * "Waiting for you" (runs parked on an ask), and the agent list. A row opens
 * the editor in the page's place. The Code tab lists the same agents but
 * edits no schedule or folder triggers. The runtime owns
 * definitions and runs; `app/use-agents-commands.ts` is the IO.
 */

import { useRef, useState, type JSX } from "react";
import type { AgentsRequest } from "../../application/chat-destination.js";
import type { LeaveGuard } from "../../application/leave-guard.js";
import type { AgentsCommands } from "../../app/use-agents-commands.js";
import type { AgentPrefill } from "../../domain/agent-editor.js";
import { runHasChat } from "../../domain/agent-inbox.js";
import {
  agentKey,
  didNotRunOf,
  pendingOf,
  type AgentModelRef,
  type AgentRunView,
  type AgentView
} from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import type { ProviderModelOption } from "../providers/model-catalog.js";
import { DestinationPage } from "../shell/DestinationPage.js";
import { AgentDescribeCard } from "./AgentDescribeCard.js";
import { AgentEditor } from "./AgentEditor.js";
import { AgentInbox } from "./AgentInbox.js";
import { AgentKeepRunningNote } from "./AgentKeepRunningNote.js";
import { AgentRowError, type RowError } from "./AgentRowError.js";
import { AgentPauseBanner } from "./AgentPauseBanner.js";
import { AgentListArea } from "./AgentListArea.js";
import { ALL_HOMES, homeOfFilter, namesAtHome } from "./agent-project-filter.js";
import { AgentTemplates } from "./AgentTemplates.js";
import { AgentWaitingList } from "./AgentWaitingList.js";
import { useAgentsScreen, type AgentsScreen, type Screen } from "./use-agents-screen.js";
import { useAgentsWorkspace, type AgentsWorkspace } from "./use-agents-workspace.js";

export interface AgentsPageProps {
  mode: ThemeMode;
  commands: AgentsCommands;
  modelOptions: ReadonlyArray<ProviderModelOption>;
  /** The model a run uses without a pick. */
  appDefaultModel: AgentModelRef | null;
  /** Native folder picker; resolves to the absolute path, null when cancelled. */
  onPickFolder: () => Promise<string | null>;
  openProviders?: (() => void) | undefined;
  /** Opens straight into an editor: a chat's pre-filled agent, or an existing one (a run chat's link). */
  request?: AgentsRequest | undefined;
  /** The shell asks it before a navigation leaves the page with unsaved edits. */
  leaveGuard?: LeaveGuard | undefined;
  /** The app-wide keeper of the open editor; without it the page keeps its own (lost with the page). */
  workspace?: AgentsWorkspace | undefined;
}

/** The agent row a Run now / Pause belongs to, as `RowError.key` names it. */
const agentRowKey = agentKey;

/** The page's one-shot commands; a failure is kept with the row it belongs to (null: the page). */
function useRowActions(
  commands: AgentsCommands,
  openRunAgent: (run: AgentRunView) => boolean
): {
  error: RowError | null;
  runNow: (agent: AgentView) => void;
  setPaused: (agent: AgentView, paused: boolean) => void;
  setAllPaused: (paused: boolean) => void;
  openResult: (run: AgentRunView) => void;
  /** Shows a failure that happened away from the page's own buttons. */
  fail: (message: string) => void;
} {
  const [failed, setFailed] = useState<{ key: string | null; message: string } | null>(null);
  const [again, setAgain] = useState<(() => Promise<string | null>) | null>(null);
  const show = (key: string | null, start: () => Promise<string | null>): Promise<void> => {
    setFailed(null);
    setAgain(() => start);
    return start().then((message) => setFailed(message === null ? null : { key, message }));
  };
  // Agents with a Run now on its way: a second click on the same row waits for the first.
  const starting = useRef(new Set<string>());
  return {
    error: failed ? { ...failed, retry: again ? () => void show(failed.key, again) : null } : null,
    runNow: (agent) => {
      const key = agentRowKey(agent);
      if (starting.current.has(key)) return;
      starting.current.add(key);
      void show(key, () => commands.onRunNow(agent)).finally(() => starting.current.delete(key));
    },
    setPaused: (agent, paused) =>
      void show(agentRowKey(agent), () => commands.onSetPaused(agent, paused)),
    setAllPaused: (paused) => void show(null, () => commands.onSetAllPaused(paused)),
    openResult: (run) =>
      void show(run.sessionId, async () => {
        // A skipped or blocked record has no chat: its agent's editor, with the check, is the place.
        if (!runHasChat(run)) {
          return openRunAgent(run) ? null : uiText("agents.inbox.agentGone");
        }
        return commands.onOpenInboxRun(run);
      }),
    fail: (message) => {
      setAgain(null);
      setFailed({ key: null, message });
    }
  };
}

type RowActions = ReturnType<typeof useRowActions>;

/** Why some scheduled code projects are not kept running in the background. */
function KeepAliveNotes({
  mode,
  commands
}: {
  mode: ThemeMode;
  commands: AgentsCommands;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <>
      {[
        commands.keepAliveSkipped > 0
          ? uiText("agents.keepAlive.limit", { count: commands.keepAliveSkipped })
          : null,
        commands.keepAliveFailed > 0
          ? uiText("agents.keepAlive.crashed", { count: commands.keepAliveFailed })
          : null
      ].map((note) =>
        note === null ? null : (
          <span
            key={note}
            role="note"
            style={{
              padding: 12,
              borderRadius: radii.card,
              background: palette.panelMuted,
              ...sizeStyle("caption"),
              color: palette.inkSecondary
            }}
          >
            {note}
          </span>
        )
      )}
    </>
  );
}

/** The page's overview: describe field, waiting runs, Results, the agent list and the templates. */
function AgentsOverview({
  mode,
  commands,
  actions,
  filter,
  onFilter,
  onNew,
  onOpen,
  onCheck,
  onConnect,
  onPickFolder
}: {
  mode: ThemeMode;
  commands: AgentsCommands;
  actions: RowActions;
  filter: string;
  onFilter: (value: string) => void;
  onNew: (prefill?: AgentPrefill) => void;
  onOpen: (agent: AgentView) => void;
  onCheck: (agent: AgentView) => void;
  onConnect: () => void;
  onPickFolder: () => Promise<string | null>;
}): JSX.Element {
  const agents = commands.listing?.agents ?? [];
  // A new automation starts where the list is looking; its handle must be free there.
  const names = namesAtHome(agents, homeOfFilter(filter), commands.homes !== null);
  const list = (
    <AgentListArea
      mode={mode}
      commands={commands}
      actions={actions}
      filter={filter}
      onFilter={onFilter}
      onOpen={onOpen}
      onCheck={onCheck}
    />
  );
  // With no agent at all the empty state comes first; an empty Results inbox adds nothing then.
  const noAgents = commands.listing !== null && agents.length === 0;
  const inbox = (
    <AgentInbox
      mode={mode}
      inbox={commands.inbox}
      error={actions.error}
      onOpen={actions.openResult}
    />
  );
  const inboxEmpty = commands.inbox.runs?.length === 0 && commands.inbox.filter === "all";
  return (
    <DestinationPage
      mode={mode}
      title={uiText("agents.page.title")}
      subtitle={
        commands.triggersHidden
          ? uiText("agents.page.subtitleCode")
          : uiText("agents.page.subtitle")
      }
      actions={
        <>
          <Button
            mode={mode}
            variant="secondary"
            onClick={() => actions.setAllPaused(!commands.status.paused)}
          >
            <PhosphorGlyph
              id={commands.status.paused ? "play" : "pause"}
              size={iconSizes.control}
            />
            {uiText(commands.status.paused ? "agents.pause.resumeAll" : "agents.pause.all")}
          </Button>
          <Button mode={mode} variant="primary" onClick={() => onNew()}>
            <PhosphorGlyph id="plus" size={iconSizes.control} />
            {uiText("agents.page.new")}
          </Button>
        </>
      }
    >
      {commands.status.paused && !commands.triggersHidden ? (
        <AgentPauseBanner mode={mode} onResume={() => commands.onSetAllPaused(false)} />
      ) : null}
      {commands.status.keepAlive ? <AgentKeepRunningNote mode={mode} onlyWhenOff /> : null}
      {actions.error?.key === null ? <AgentRowError mode={mode} error={actions.error} /> : null}
      <AgentDescribeCard
        mode={mode}
        showChips={!commands.triggersHidden}
        services={commands.editor}
        existingNames={names}
        onContinue={onNew}
        onCreate={(drafted, simulate) => {
          // A described automation starts where the list is looking.
          const draft = commands.homes
            ? { ...drafted, homeProjectId: homeOfFilter(filter) }
            : drafted;
          return simulate
            ? commands.onCreateAndSimulate(draft, actions.fail)
            : commands.onSave(draft, undefined, { create: true });
        }}
      />
      <KeepAliveNotes mode={mode} commands={commands} />
      <AgentWaitingList
        mode={mode}
        waiting={commands.status.waiting}
        onAnswer={commands.onAnswerWaiting}
        onOpen={commands.onOpenRun}
      />
      {noAgents ? list : null}
      {noAgents && inboxEmpty ? null : inbox}
      {noAgents ? null : list}
      {commands.triggersHidden ? null : (
        <AgentTemplates
          mode={mode}
          templates={commands.templates}
          existingNames={names}
          onPick={onNew}
          onConnect={onConnect}
          onPickFolder={onPickFolder}
        />
      )}
    </DestinationPage>
  );
}

/** One agent's editor with everything the page hands it. */
function AgentEditorScreen({
  props,
  state,
  workspace,
  screen
}: {
  props: AgentsPageProps;
  state: AgentsScreen;
  workspace: AgentsWorkspace;
  screen: Extract<Screen, { kind: "edit" }>;
}): JSX.Element {
  const { mode, commands } = props;
  const { agents } = state;
  const original = state.current;
  return (
    <AgentEditor
      key={screen.key}
      mode={mode}
      draft={screen.draft}
      original={original}
      existingNames={namesAtHome(agents, screen.draft.homeProjectId, commands.homes !== null)}
      triggersHidden={commands.triggersHidden}
      homes={commands.homes}
      modelOptions={props.modelOptions}
      appDefaultModel={props.appDefaultModel}
      initialSheet={screen.sheet}
      initialSheetIndex={screen.sheetIndex}
      focusPrompt={screen.focusPrompt}
      focusHandle={screen.focusHandle}
      servingFor={commands.servingFor}
      thinkingFor={commands.thinkingFor}
      services={commands.editor}
      onConnect={commands.onOpenConnectors}
      onDryRun={commands.onDryRun}
      onPickFolder={props.onPickFolder}
      openProviders={props.openProviders}
      linkConsent={{
        allowed: original ? commands.linkConsent.allowed(original) : false,
        revoke: () => original && commands.linkConsent.revoke(original)
      }}
      onTrust={commands.onTrust}
      onDirtyChange={state.onDirtyChange}
      onSavedHandle={state.onSavedHandle}
      onBack={state.backToOverview}
      onSave={commands.onSave}
      onTestRun={commands.onTestRun}
      onSaveAndRun={commands.onSaveAndRun}
      onRunSaved={commands.onRunSaved}
      pending={original ? pendingOf(commands.status, original) : []}
      didNotRun={original ? didNotRunOf(commands.status, original) : undefined}
      onReload={commands.onReload}
      showCheck={screen.showCheck}
      onDelete={commands.onDelete}
      loadRuns={commands.loadRuns}
      onOpenRun={commands.onOpenInboxRun}
      onSetPaused={commands.onSetPaused}
      onCheck={commands.onCheck}
      onOpenLibrary={commands.onOpenLibrary}
      waiting={commands.status.waiting}
      onAnswerWaiting={commands.onAnswerWaiting}
      parking={workspace.parkingFor(screen.key)}
    />
  );
}

/** The listed agent a result belongs to (same handle; the run's project when both name one). */
function agentOfRun(agents: readonly AgentView[], run: AgentRunView): AgentView | undefined {
  const named = agents.filter((agent) => agent.name === run.agent);
  return named.find((agent) => !run.projectId || agent.projectId === run.projectId) ?? named[0];
}

export function AgentsPage(props: AgentsPageProps): JSX.Element {
  const { mode, commands } = props;
  const ownWorkspace = useAgentsWorkspace();
  const workspace = props.workspace ?? ownWorkspace;
  const [filter, setFilter] = useState(ALL_HOMES);
  const state = useAgentsScreen(
    commands,
    props.request,
    workspace,
    props.leaveGuard,
    commands.homes ? homeOfFilter(filter) : null
  );
  const actions = useRowActions(commands, (run) => {
    const agent = agentOfRun(state.agents, run);
    if (!agent) return false;
    state.open(agent, { showCheck: true });
    return true;
  });
  const { screen, held } = state;

  if (screen.kind === "edit") {
    return (
      <>
        {held ? (
          <AlertDialog
            mode={mode}
            title={uiText("agents.editor.discardTitle")}
            message={uiText("agents.editor.discardMessage")}
            onDismiss={state.keepEditing}
            actions={[
              {
                label: uiText("agents.editor.keepEditing"),
                role: "cancel",
                onSelect: state.keepEditing
              },
              {
                label: uiText("agents.editor.discard"),
                role: "destructive",
                actionId: "agent.edits.discard",
                onSelect: state.discardAndApply
              }
            ]}
          />
        ) : null}
        <AgentEditorScreen props={props} state={state} workspace={workspace} screen={screen} />
      </>
    );
  }

  return (
    <AgentsOverview
      mode={mode}
      commands={commands}
      actions={actions}
      filter={filter}
      onFilter={setFilter}
      onNew={state.startNew}
      onOpen={state.open}
      onCheck={(agent) => state.open(agent, { showCheck: true })}
      onConnect={commands.onOpenConnectors}
      onPickFolder={props.onPickFolder}
    />
  );
}
