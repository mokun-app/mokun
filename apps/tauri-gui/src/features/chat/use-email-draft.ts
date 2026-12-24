/**
 * Editing state of an email draft card. The local rows are seeded from the
 * presentation once; a later state upsert never replaces unsaved typing
 * (`reconcileEmailDraft`). Edits save through `updateEmailDraft` after a short
 * pause; `flush` saves at once and returns the runtime's `mailto:` URL.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  fieldsFromForm,
  formFromDraft,
  reconcileEmailDraft,
  sameForm,
  type EmailDraftFields,
  type EmailDraftForm,
  type EmailDraftFormField,
  type EmailDraftView
} from "../../domain/email-draft.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";

export interface EmailDraftSaveReply {
  success: boolean;
  mailtoUrl?: string;
  reason?: string;
}

export interface EmailDraftActions {
  /** The chat the cards stand in; every save names it. */
  sessionId: string | null;
  /** `updateEmailDraft`: stores the fields, returns the recomputed `mailto:` URL. */
  update: (messageId: string, draft: EmailDraftFields) => Promise<EmailDraftSaveReply>;
  /** Hand a `mailto:` URL to the OS mail client. */
  openMail: (mailtoUrl: string) => Promise<void>;
}

export type EmailDraftFlush = { ok: true; mailtoUrl: string } | { ok: false; reason: string };

/** Pause after the last keystroke before the draft is saved.
 * @provenance design — long enough to batch a word, short enough to land before a click elsewhere. */
export const EMAIL_DRAFT_SAVE_DELAY_MS = 600;

/** The drafts with an edit not answered by the runtime yet, each by its save. */
const unsaved = new Set<() => Promise<unknown>>();
const listeners = new Set<() => void>();

function noteUnsaved(save: () => Promise<unknown>, pending: boolean): void {
  if (unsaved.has(save) === pending) return;
  if (pending) unsaved.add(save);
  else unsaved.delete(save);
  for (const listener of [...listeners]) listener();
}

/** The leave-guard probe over every mail draft: a quit waits for the last edit. */
export const unsavedEmailDrafts = {
  isDirty: (): boolean => unsaved.size > 0,
  flush: (): Promise<unknown> => Promise.all([...unsaved].map((save) => save())),
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
};

export interface EmailDraftEditor {
  form: EmailDraftForm;
  setField: (field: EmailDraftFormField, value: string) => void;
  /** Save pending edits now; resolves with the URL to open. */
  flush: () => Promise<EmailDraftFlush>;
  /** Last save failure (cleared by the next successful save). */
  saveError: string | null;
}

export interface EmailDraftEditorInput {
  messageId: string;
  draft: EmailDraftView;
  update: EmailDraftActions["update"] | undefined;
  delayMs?: number;
}

export function useEmailDraftEditor(input: EmailDraftEditorInput): EmailDraftEditor {
  const { messageId, draft, update, delayMs = EMAIL_DRAFT_SAVE_DELAY_MS } = input;
  const [form, setForm] = useState<EmailDraftForm>(() => formFromDraft(draft));
  const [saveError, setSaveError] = useState<string | null>(null);
  const formRef = useRef(form);
  const baseRef = useRef(form);
  const mailtoRef = useRef(draft.mailtoUrl);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chainRef = useRef<Promise<unknown>>(Promise.resolve());
  const mountedRef = useRef(true);
  const updateRef = useRef(update);
  updateRef.current = update;

  useEffect(() => {
    const incoming = formFromDraft(draft);
    const next = reconcileEmailDraft({ form: formRef.current, base: baseRef.current }, incoming);
    if (next.base === incoming) mailtoRef.current = draft.mailtoUrl;
    baseRef.current = next.base;
    if (next.form !== formRef.current) {
      formRef.current = next.form;
      setForm(next.form);
    }
  }, [draft]);

  const save = useCallback(async (): Promise<EmailDraftFlush> => {
    const snapshot = formRef.current;
    if (sameForm(snapshot, baseRef.current)) return { ok: true, mailtoUrl: mailtoRef.current };
    const run = updateRef.current;
    if (!run) return { ok: false, reason: uiText("chat.emailDraft.saveFailed") };
    let reply: EmailDraftSaveReply;
    try {
      reply = await run(messageId, fieldsFromForm(snapshot));
    } catch (error) {
      reply = { success: false, reason: unknownErrorMessage(error) };
    }
    if (!reply.success) {
      const reason = reply.reason || uiText("chat.emailDraft.saveFailed");
      if (mountedRef.current) setSaveError(reason);
      return { ok: false, reason };
    }
    baseRef.current = snapshot;
    if (reply.mailtoUrl) mailtoRef.current = reply.mailtoUrl;
    if (mountedRef.current) setSaveError(null);
    return { ok: true, mailtoUrl: mailtoRef.current };
  }, [messageId]);

  // Saves run one after another; a queued save reads the latest rows when it starts.
  const flush = useCallback((): Promise<EmailDraftFlush> => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const task = chainRef.current.then(save);
    chainRef.current = task;
    void task.then(() => {
      if (chainRef.current === task && timerRef.current === null) noteUnsaved(flush, false);
    });
    return task;
  }, [save]);

  const setField = useCallback(
    (field: EmailDraftFormField, value: string) => {
      const next = { ...formRef.current, [field]: value };
      formRef.current = next;
      setForm(next);
      noteUnsaved(flush, true);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void flush();
      }, delayMs);
    },
    [delayMs, flush]
  );

  // Scrolling the card out of a windowed transcript must not drop a pending edit.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
        void flush();
      }
    };
  }, [flush]);

  return { form, setField, flush, saveError };
}
