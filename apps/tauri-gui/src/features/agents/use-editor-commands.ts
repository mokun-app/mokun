/**
 * The editor's commands that save, start or delete: Save, Test run and Run now
 * (each starts with a save while the form has unsaved changes, and a failed
 * save starts nothing) and Delete. One at a time; the editor only draws them.
 */

import { useRef } from "react";
import type { SaveOptions } from "../../app/use-agent-write-commands.js";
import type { AgentDraft, AgentPlace } from "../../domain/agent-editor.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import type { AgentEditorProps } from "./AgentEditor.js";
import type { Busy } from "./use-editor-session.js";

export interface EditorCommandsInput {
  props: AgentEditorProps;
  draft: AgentDraft;
  ready: boolean;
  /** The form has unsaved changes (or the agent was never saved): a run saves first. */
  needsSave: boolean;
  /** The agent was written; `digest` is what the file digests to now (the next save is conditional on it). */
  markSaved: (saved: AgentDraft, digest?: string) => void;
  /** What a save of this form is conditional on (`create` for a new agent, else the digest it loaded); `overwrite` drops the digest. */
  saveOptions: (overwrite: boolean) => SaveOptions;
  /** The runtime refused the condition. */
  onRefused: (code: "agent_changed" | "agent_exists") => void;
  /** The file was moved to another home before the save after it failed. */
  onMoved: (place: AgentPlace) => void;
  setBusy: (busy: Busy) => void;
  setError: (message: string | null) => void;
  setConfirmDelete: (open: boolean) => void;
}

export function useEditorCommands(input: EditorCommandsInput) {
  const { props, draft, ready, needsSave, markSaved, saveOptions, onRefused, onMoved } = input;
  const { setBusy, setError, setConfirmDelete } = input;
  const { original } = props;
  const inFlight = useRef(false);

  /** One command at a time: a second click while one is on its way does nothing. */
  const guarded = async (start: () => void, work: () => Promise<void>): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    start();
    try {
      await work();
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  /** `overwrite`: save without the "file has not changed" condition (after the person chose to). */
  const run = async (
    kind: "save" | "test" | "run",
    action: (
      d: AgentDraft,
      onSaved: (digest?: string) => void,
      options: SaveOptions
    ) => Promise<string | null>,
    overwrite = false
  ): Promise<void> => {
    if (!ready) return;
    const snapshot = draft;
    await guarded(
      () => {
        setBusy(kind);
        setError(null);
      },
      async () => {
        let refused = false;
        const options: SaveOptions = {
          ...saveOptions(overwrite),
          onMoved,
          onRefused: (code) => {
            refused = true;
            onRefused(code);
          }
        };
        const failure = await action(
          snapshot,
          (digest) => markSaved(snapshot, digest),
          options
        ).catch((thrown: unknown) => unknownErrorMessage(thrown));
        // A refused precondition has its own notice; the generic error would say it twice.
        if (failure !== null && !refused) setError(failure);
      }
    );
  };

  /** Test run or Run now of the version on screen: "Save and …" while it has unsaved changes. */
  const start = (kind: "test" | "run"): Promise<void> => {
    const test = kind === "test";
    return run(kind, (d, onSaved, options) => {
      if (needsSave) {
        return test
          ? props.onTestRun(d, onSaved, options)
          : props.onSaveAndRun(d, false, onSaved, options);
      }
      return props.onRunSaved(original ?? { name: d.handle, source: d.scope }, test);
    });
  };

  const remove = async (): Promise<void> => {
    if (!original) return;
    await guarded(
      () => setBusy("delete"),
      async () => {
        const failure = await props
          .onDelete(original)
          .catch((thrown: unknown) => unknownErrorMessage(thrown));
        setConfirmDelete(false);
        if (failure !== null) setError(failure);
        else props.onBack();
      }
    );
  };

  return { run, start, remove };
}
