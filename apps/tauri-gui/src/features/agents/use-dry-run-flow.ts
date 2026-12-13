/**
 * "Dry run" of the editor: run the form as it is on screen
 * (saving nothing), show what it would have done and let "Allow all" / "Review"
 * add the rules it needed to the draft as unsaved changes. Starting, polling,
 * the record and the rule grammar are the runtime's (`runAgent {dryRun}`,
 * `listAgentRuns`, `editAgentGrants`).
 */

import { useRef, useState, type RefObject } from "react";
import type { AgentsResult } from "../../application/agents-api.js";
import { missingGrants } from "../../domain/agent-dry-run-view.js";
import type { AgentDraft } from "../../domain/agent-editor.js";
import { uiText } from "../../i18n/ui-text.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import type { AgentRunView, AgentView } from "../../domain/agents.js";
import { useDryRun } from "./use-dry-run.js";

export interface DryRunFlowInput {
  draft: AgentDraft;
  original: AgentView | null;
  /** Whether the draft can be saved and run now. */
  ready: boolean;
  loadRuns: (agent: Pick<AgentView, "name" | "source">) => Promise<AgentsResult<AgentRunView[]>>;
  /** Starts the dry run of the form; resolves to its session id. Nothing is saved. */
  onDryRun: (draft: AgentDraft) => Promise<AgentsResult<string>>;
  /** The runtime's grant edit (`editAgentGrants`): a string list, `{ error }` when it refused, null when it could not answer. */
  editGrants: (
    grants: readonly string[],
    change: { kind: "addRules"; rules: string[] }
  ) => Promise<string[] | { error: string } | null>;
  edit: (next: Partial<AgentDraft>) => void;
  onError: (message: string | null) => void;
  /** What the editor was left with, to follow the same dry run again. */
  initial?: { target: string | null; highlight: readonly string[] } | undefined;
}

export interface DryRunFlow {
  /** Starting the run. */
  starting: boolean;
  start: () => void;
  run: AgentRunView | undefined;
  pending: boolean;
  missing: string[];
  allowAll: () => void;
  review: () => void;
  /** "Allow all" or "Review" added rules to the form this editor has open. */
  added: boolean;
  /** Rules to draw as new in the permission editor. */
  highlight: ReadonlySet<string>;
  /** The session of the dry run being followed. */
  target: string | null;
  anchorRef: RefObject<HTMLDivElement | null>;
}

export function useDryRunFlow(input: DryRunFlowInput): DryRunFlow {
  const { draft, original } = input;
  const [starting, setStarting] = useState(false);
  const [highlight, setHighlight] = useState<ReadonlySet<string>>(
    new Set(input.initial?.highlight)
  );
  const [added, setAdded] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const agent = { name: draft.handle, source: draft.scope };
  const watched = useDryRun(
    () => input.loadRuns(agent),
    original !== null && !original.readOnly,
    input.initial?.target ?? null
  );
  const missing = missingGrants(watched.run, draft.grants);

  const start = (): void => {
    if (!input.ready || starting) return;
    setStarting(true);
    input.onError(null);
    void input
      .onDryRun(draft)
      .catch(
        (thrown: unknown): AgentsResult<string> => ({
          ok: false,
          error: unknownErrorMessage(thrown)
        })
      )
      .then((result) => {
        if (!result.ok) {
          input.onError(result.error);
          return;
        }
        watched.watch(result.value);
      })
      .finally(() => setStarting(false));
  };
  const allowAll = (): void => {
    void input
      .editGrants(draft.grants, { kind: "addRules", rules: missing })
      .catch((): null => null)
      .then((edited) => {
        if (edited === null || !Array.isArray(edited)) {
          input.onError(edited === null ? uiText("agents.permissions.editFailed") : edited.error);
          return;
        }
        setAdded(true);
        input.edit({ grants: edited });
      });
  };
  const review = (): void => {
    setHighlight(new Set(missing));
    allowAll();
    anchorRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  return {
    starting,
    start,
    run: watched.run,
    pending: watched.pending,
    missing,
    allowAll,
    review,
    added,
    highlight,
    target: watched.target,
    anchorRef
  };
}
