/**
 * Describe -> draft -> confirm of the Agents page. One model call turns the
 * sentence into the fields of a definition (`draftAgent`); the confirm card
 * shows them and offers Edit (the editor, pre-filled) or Create (saved as
 * is). When the draft cannot be had — no model, an unusable answer — the
 * caller's plain pre-fill takes over without a word.
 */

import { useRef, useState } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import {
  buildDraftConfirm,
  draftToCreate,
  prefillFromDraft,
  type DraftConfirmView
} from "../../domain/agent-draft-confirm.js";
import type { AgentDraft, AgentPrefill } from "../../domain/agent-editor.js";
import { triggerLabel } from "../../domain/agent-triggers.js";
import type { AgentDraftView } from "../../domain/agent-draft-view.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";

export interface DraftFlowInput {
  services: Pick<
    AgentEditorServices,
    "draftFromText" | "previewTrigger" | "describeGrants" | "suggestName"
  >;
  /** The project a drafted agent will live in; absent = the one on screen. */
  home: string | null | undefined;
  /** Open the editor with this pre-fill. */
  onEdit: (prefill: AgentPrefill) => void;
  /** The plain pre-fill when no draft could be made. */
  onFallback: (text: string) => void;
  /** Save a ready draft, and with `simulate` start a dry run of it; resolves to an error message, null on success. */
  onCreate: (draft: AgentDraft, simulate: boolean) => Promise<string | null>;
}

interface Pending {
  draft: AgentDraftView;
  /** The runtime's free handle for the draft; "" when it has none. */
  handle: string;
  view: DraftConfirmView;
  /** Null: the editor must settle a part first (no handle, no instructions). */
  creatable: AgentDraft | null;
}

export interface DraftFlow {
  drafting: boolean;
  creating: boolean;
  pending: Pending | null;
  error: string | null;
  /** Start drafting `text`. */
  submit: (text: string) => void;
  edit: () => void;
  /** Save the draft; with `simulate` also start a dry run and open its chat. */
  create: (simulate?: boolean) => void;
  dismiss: () => void;
}

async function confirmOf(draft: AgentDraftView, input: DraftFlowInput): Promise<Pending> {
  const triggers = await Promise.all(
    draft.triggers.map(async (trigger) => {
      const preview = await input.services.previewTrigger(trigger);
      return preview?.valid && preview.summary ? preview.summary : triggerLabel(trigger);
    })
  );
  const described = await input.services.describeGrants(draft.grants);
  const answer =
    draft.name || draft.title.trim() !== ""
      ? await input.services.suggestName(draft.title, draft.name || undefined, input.home)
      : null;
  const handle = answer?.name ?? "";
  return {
    draft,
    handle,
    view: buildDraftConfirm(draft, {
      triggers,
      grantsSummary: described?.summary ?? "",
      handle
    }),
    creatable: draftToCreate(draft, handle)
  };
}

export function useDraftFlow(input: DraftFlowInput): DraftFlow {
  const [drafting, setDrafting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The drafting whose answer still counts: dismiss and a newer submit move it on. */
  const generation = useRef(0);
  const busy = useRef(false);
  const saving = useRef(false);

  const submit = (text: string): void => {
    if (busy.current) return;
    busy.current = true;
    const mine = ++generation.current;
    setDrafting(true);
    setError(null);
    void (async () => {
      try {
        const draft = await input.services.draftFromText(text);
        if (mine !== generation.current) return;
        if (draft === null || draft.prompt === "") {
          input.onFallback(text);
          return;
        }
        const confirmed = await confirmOf(draft, input);
        if (mine === generation.current) setPending(confirmed);
      } catch (thrown) {
        if (mine === generation.current) setError(unknownErrorMessage(thrown));
      } finally {
        if (mine === generation.current) {
          busy.current = false;
          setDrafting(false);
        }
      }
    })();
  };
  const edit = (): void => {
    if (!pending) return;
    const prefill = prefillFromDraft(pending.draft, pending.handle);
    setPending(null);
    input.onEdit(prefill);
  };
  const create = (simulate = false): void => {
    if (!pending?.creatable || saving.current) return;
    saving.current = true;
    const mine = generation.current;
    setCreating(true);
    setError(null);
    void input
      .onCreate(pending.creatable, simulate)
      .catch((thrown: unknown) => unknownErrorMessage(thrown))
      .then((failure) => {
        if (mine !== generation.current) return;
        if (failure === null) setPending(null);
        else setError(failure);
      })
      .finally(() => {
        saving.current = false;
        setCreating(false);
      });
  };
  /** Closing the card (or the describe field) also drops a drafting still on its way. */
  const dismiss = (): void => {
    generation.current += 1;
    busy.current = false;
    setDrafting(false);
    setPending(null);
  };
  return { drafting, creating, pending, error, submit, edit, create, dismiss };
}
