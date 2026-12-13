/**
 * The agent editor's working state: the draft being edited, what is busy, the
 * trigger sheet, the dry run, and the save / test / delete commands. The
 * editor itself only draws it.
 */

import { useEffect, useRef, useState } from "react";
import type { SaveOptions } from "../../app/use-agent-write-commands.js";
import { placeOf, saveHintOf, type AgentDraft } from "../../domain/agent-editor.js";
import type { AgentTrigger, AgentView } from "../../domain/agents.js";
import type { AgentEditorProps } from "./AgentEditor.js";
import type { TriggerSheetKind } from "./agent-trigger-form.js";
import { useDryRunFlow } from "./use-dry-run-flow.js";
import { useReloadFromDisk, useHandleState } from "./use-editor-handle-reload.js";
import { draftSnapshot, type EditorSnapshot } from "./use-agents-workspace.js";
import { useEditorCommands } from "./use-editor-commands.js";
import { useTriggerWording } from "./use-trigger-wording.js";

export type Busy = "save" | "test" | "run" | "delete" | null;

const snapshotOf = draftSnapshot;

export type SheetState = { kind: TriggerSheetKind; index: number | null } | null;

/** `trigger` added, or replacing the one at `index`. */
export function withTrigger(
  triggers: readonly AgentTrigger[],
  index: number | null,
  trigger: AgentTrigger
): AgentTrigger[] {
  return index === null
    ? [...triggers, trigger]
    : triggers.map((entry, at) => (at === index ? trigger : entry));
}

/** Library ref of the file the newest delivered run of `agent` wrote, once its runs are loaded. */
function useLastDeliveredFile(
  agent: AgentView | null,
  loadRuns: AgentEditorProps["loadRuns"]
): string | undefined {
  const [file, setFile] = useState<string | undefined>(undefined);
  const loaded = useRef(false);
  useEffect(() => {
    if (!agent || loaded.current) return;
    loaded.current = true;
    void loadRuns(agent).then((result) => {
      if (result.ok) setFile(result.value.find((run) => run.deliveredFile)?.deliveredFile);
    });
  }, [agent, loadRuns]);
  return file;
}

/** Tells the host whether the draft has unsaved changes and warns before the window unloads. */
function useUnsavedChangesGuard(dirty: boolean, onDirtyChange: AgentEditorProps["onDirtyChange"]) {
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}

/** Leaving the editor for a run's chat (or any other page) keeps it; Back drops it. */
function useParkOnLeave(parking: AgentEditorProps["parking"], snapshot: EditorSnapshot): void {
  const parked = useRef<EditorSnapshot | null>(null);
  parked.current = snapshot;
  const host = useRef(parking);
  host.current = parking;
  useEffect(
    () => () => {
      if (parked.current) host.current?.park(parked.current);
    },
    []
  );
}

function initialSheetOf(props: AgentEditorProps): SheetState {
  return props.initialSheet
    ? { kind: props.initialSheet, index: props.initialSheetIndex ?? null }
    : null;
}

/** What a save of the form is conditional on: `create` for an agent never saved, else the digest it loaded. */
function saveOptionsOf(
  draft: AgentDraft,
  savedHandle: string | null,
  loadedDigest: string | undefined,
  overwrite: boolean
): SaveOptions {
  if (draft.isNew && savedHandle === null) return { create: true };
  return loadedDigest && !overwrite ? { expectedDigest: loadedDigest } : {};
}

/** The unsaved-changes guard, the parked snapshot, the dry run and the trigger wording of the editor. */
function useEditorPanels(input: {
  props: AgentEditorProps;
  draft: AgentDraft;
  ready: boolean;
  dirty: boolean;
  baseline: string;
  savedHandle: string | null;
  locked: boolean;
  loadedDigest: string | undefined;
  edit: (next: Partial<AgentDraft>) => void;
  onError: (message: string | null) => void;
}) {
  const { props, draft, edit } = input;
  const restored = props.parking?.snapshot;
  useUnsavedChangesGuard(input.dirty, props.onDirtyChange);
  const dry = useDryRunFlow({
    draft,
    original: props.original,
    ready: input.ready,
    loadRuns: props.loadRuns,
    onDryRun: props.onDryRun,
    editGrants: props.services.editGrants,
    edit,
    onError: input.onError,
    initial: restored ? { target: restored.dryTarget, highlight: restored.highlight } : undefined
  });
  useParkOnLeave(props.parking, {
    draft,
    baseline: input.baseline,
    savedHandle: input.savedHandle,
    locked: input.locked,
    loadedDigest: input.loadedDigest,
    dryTarget: dry.target,
    highlight: [...dry.highlight]
  });
  const wording = useTriggerWording(draft.triggers, props.original, props.services.previewTrigger);
  return { dry, wording };
}

export function useEditorSession(props: AgentEditorProps) {
  const { original } = props;
  const restored = props.parking?.snapshot;
  const [draft, setDraft] = useState<AgentDraft>(restored?.draft ?? props.draft);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const [locked, setLocked] = useState(restored?.locked ?? original?.readOnly === true);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState(() => initialSheetOf(props));
  const lastFile = useLastDeliveredFile(original, props.loadRuns);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [baseline, setBaseline] = useState(() => restored?.baseline ?? snapshotOf(props.draft));
  // Save keeps the editor open: the quiet "Saved" mark stands until the next edit.
  const [justSaved, setJustSaved] = useState(false);

  // A save (by Save or a run that saves first) makes the agent exist: its handle is its own from
  // then on, the draft is no longer new, and what was saved is the new "unchanged".
  const [savedHandle, setSavedHandle] = useState<string | null>(restored?.savedHandle ?? null);
  // What the file digested to when the editor last saw it: the next save is conditional on it.
  const [loadedDigest, setLoadedDigest] = useState<string | undefined>(
    restored ? restored.loadedDigest : original?.trustDigest
  );
  const [changedOnDisk, setChangedOnDisk] = useState(false);
  const [handleTaken, setHandleTaken] = useState(false);
  const markSaved = (saved: AgentDraft, digest?: string): void => {
    setSavedHandle(saved.handle);
    setLoadedDigest(digest);
    setChangedOnDisk(false);
    setHandleTaken(false);
    // What was saved is where the file lives now: the next save moves it only from here.
    const placed = placeOf(saved);
    setDraft((prev) => ({ ...prev, isNew: false, placed }));
    setBaseline(snapshotOf({ ...saved, isNew: false, placed }));
    setJustSaved(true);
  };
  // A copy of an imported agent keeps its handle: the copy shadows the import.
  useEffect(() => props.onSavedHandle?.(savedHandle), [savedHandle, props.onSavedHandle]);
  const { check, edit, suggested } = useHandleState({
    ...{ draft, handleTaken, setHandleTaken, setDraft, baseline, setBaseline, latestDraft },
    taken: props.existingNames.filter((name) => name !== original?.name && name !== savedHandle),
    suggest: props.services.suggestName
  });
  const ready = check.blocking === null && busy === null && !locked;
  const dirty = snapshotOf(draft) !== baseline;
  // A run starts the version on screen: what is not saved yet is saved first, never silently.
  const needsSave = dirty || (original === null && savedHandle === null);
  const { dry, wording } = useEditorPanels({
    props,
    draft,
    ready,
    dirty,
    baseline,
    savedHandle,
    locked,
    loadedDigest,
    edit,
    onError: setError
  });

  const { run, start, remove } = useEditorCommands({
    props,
    draft,
    ready,
    needsSave,
    markSaved,
    saveOptions: (overwrite) => saveOptionsOf(draft, savedHandle, loadedDigest, overwrite),
    onRefused: (code) => {
      if (code === "agent_changed") {
        setChangedOnDisk(true);
        return;
      }
      setHandleTaken(true);
      if (!draft.handleEdited) suggested.askAgain();
    },
    onMoved: (placed) => setDraft((prev) => ({ ...prev, placed })),
    setBusy,
    setError,
    setConfirmDelete
  });

  const { confirmReload, setConfirmReload, reload, requestReload } = useReloadFromDisk({
    original,
    scope: draft.scope,
    dirty,
    onReload: props.onReload,
    onError: setError,
    adopt: (next, digest) => {
      setDraft(next);
      setBaseline(snapshotOf(next));
      setLoadedDigest(digest);
      setChangedOnDisk(false);
      setJustSaved(false);
    }
  });

  /** Back: straight out when nothing changed, else after the user confirms discarding. */
  const requestBack = (): void => {
    if (dirty) setConfirmDiscard(true);
    else props.onBack();
  };

  const saveTrigger = (trigger: AgentTrigger): void => {
    edit({ triggers: withTrigger(draft.triggers, sheet?.index ?? null, trigger) });
    setSheet(null);
  };

  return {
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
    saved: justSaved && !dirty && busy === null,
    hint: saveHintOf(draft, check),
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
    /** Save without the "file has not changed" condition, after the person chose to. */
    saveAnyway: () => run("save", props.onSave, true)
  };
}
