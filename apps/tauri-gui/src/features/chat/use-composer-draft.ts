/**
 * The composer's draft: the text, the single-flight send, the slash palette
 * and `#file` mention state, and the keys that drive them. Enter sends (a run
 * that is generating queues it), Shift+Enter breaks the line, empty drafts
 * send only with admitted attachments and never while an upload is in flight;
 * a failed send keeps the draft and reports the reason.
 */

import type { KeyboardEvent, RefObject } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  composerDraftOf,
  dropSentDraft,
  forgetUnconfirmed,
  keepComposerDraft,
  onDraftHandedBack
} from "../../application/composer-drafts.js";
import {
  composerSendOptions,
  filterComposerCommands,
  insertCommand,
  leadingCommand,
  slashQuery,
  type ComposerCommandView,
  type ComposerSurface
} from "../../domain/composer-commands.js";
import {
  agentCompletions,
  agentMentionQuery,
  insertAgentMention
} from "../../domain/agent-mention.js";
import type { AgentView } from "../../domain/agents.js";
import { composerHighlightTokens } from "../../domain/composer-highlight.js";
import type { SubmitTopic } from "../../domain/submit-topic.js";
import { pickWhimsicalPlaceholder } from "./composer-placeholders.js";
import type { ProviderRemedy } from "../../domain/failure-notice.js";
import type { ComposerSendResult } from "./composer-types.js";
import { answerPromptFromComposer } from "../interactions/inline-prompt-chrome.js";
import { useFileMention, type FileMentionSearch } from "./use-file-mention.js";
import { useMessageRecall, type RecallSource } from "./use-message-recall.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ComposerDraftInput {
  ready: boolean;
  sendBlocked: boolean;
  surface: ComposerSurface;
  commands: readonly ComposerCommandView[];
  /** Agents an `@` at the start of the draft completes. */
  agents: readonly AgentView[];
  /** Session MCP pins that ride along with a send. */
  mcpServers: readonly string[];
  attachmentsPending: boolean;
  attachmentsReady: number;
  /** Comments on changed lines go along: they are a message without any text. */
  hasComments: boolean;
  submitTopic: SubmitTopic | null;
  seedDraft: { text: string; nonce: number } | null | undefined;
  /** The focused chat; a draft stays with the chat it was typed in. */
  sessionId: string | null;
  onSend: (
    text: string,
    options?: { commandHint?: ComposerCommandView; chatMcpServers?: string[] }
  ) => Promise<ComposerSendResult>;
  onSearchFiles: FileMentionSearch | undefined;
  /** Set while no model is selected: send keeps the draft and opens the model choice. */
  onNeedModel?: (() => void) | undefined;
  /** A refused send names its fix: open it, keep the draft, show no error. */
  onRemedy?: ((remedy: ProviderRemedy) => void) | undefined;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** The messages the arrows bring back; absent while the arrows have other work. */
  recall?: RecallSource | undefined;
  /** While a sent message is rewritten: Esc (with no palette open) cancels it. */
  editing?: { messageId: string; onCancel: () => void } | null | undefined;
  /** Esc with nothing nearer to end; absent without a run to stop, or while a question waits. */
  onStop?: (() => void) | undefined;
  /** Shift+Tab; absent where the chat has no approval mode. */
  onCycleMode?: (() => void) | undefined;
}

/** Esc ends the nearest thing it can (an edit, then the run); Shift+Tab goes to the next approval mode. */
function fieldKey(
  event: KeyboardEvent<HTMLTextAreaElement>,
  input: Pick<ComposerDraftInput, "editing" | "onStop" | "onCycleMode">
): boolean {
  const backTab = event.key === "Tab" && event.shiftKey;
  const act =
    event.key === "Escape"
      ? (input.editing?.onCancel ?? input.onStop)
      : backTab
        ? input.onCycleMode
        : undefined;
  if (!act) return false;
  event.preventDefault();
  act();
  return true;
}

/** A plain key in the empty field that answers the question standing over it. */
function promptKey(
  event: KeyboardEvent<HTMLTextAreaElement>,
  { editing }: Pick<ComposerDraftInput, "editing">
): boolean {
  if (editing || event.repeat || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey)
    return false;
  const answered = answerPromptFromComposer(event.key);
  if (answered) event.preventDefault();
  return answered;
}

/** The one send path: the slash hint and the session MCP pins ride along. */
function dispatchDraft(
  onSend: ComposerDraftInput["onSend"],
  text: string,
  commands: readonly ComposerCommandView[],
  mcpServers: readonly string[]
): Promise<ComposerSendResult> {
  const extras = composerSendOptions(text, commands, mcpServers);
  return extras ? onSend(text, extras) : onSend(text);
}

/**
 * The palette over a draft — `/` completes commands, a leading `@` agents —
 * with the filtered rows, the highlighted one, and its dismissal.
 */
function useSlashPalette(
  draft: string,
  commands: readonly ComposerCommandView[],
  agents: readonly AgentView[],
  surface: ComposerSurface
) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const query = slashQuery(draft);
  const agentQuery = agentMentionQuery(draft);
  const items = useMemo(() => {
    if (query !== null) return filterComposerCommands(commands, query, surface);
    return agentQuery !== null ? agentCompletions(agents, agentQuery) : [];
  }, [query, agentQuery, commands, agents, surface]);
  // A path starts with a slash too and is no search for a command.
  const searching = query !== null && !query.includes("/") && commands.length > 0;
  const open = !dismissed && (items.length > 0 || searching);
  return {
    query,
    items,
    open,
    active: items.length > 0 ? Math.min(activeIndex, items.length - 1) : -1,
    /** The draft changed or was replaced: the highlight returns to the top and the palette may reopen. */
    reset: (closed = false) => {
      setActiveIndex(0);
      setDismissed(closed);
    },
    dismiss: () => setDismissed(true),
    move: (step: number) => setActiveIndex((value) => (value + step + items.length) % items.length)
  };
}

/** The open palette's keys; true when the key was taken. */
function slashKey(
  event: KeyboardEvent<HTMLTextAreaElement>,
  slash: ReturnType<typeof useSlashPalette>,
  select: (command: ComposerCommandView) => void
): boolean {
  // Without a row to pick, Return sends the text as it is.
  if (slash.items.length === 0 && event.key !== "Escape") return false;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    slash.move(event.key === "ArrowDown" ? 1 : -1);
  } else if (event.key === "Enter" || event.key === "Tab") {
    const command = slash.items[slash.active];
    if (command) select(command);
  } else if (event.key === "Escape") {
    slash.dismiss();
  } else {
    return false;
  }
  event.preventDefault();
  return true;
}

/**
 * The draft belongs to its chat (`composer-drafts`): it is swapped with the
 * focused chat, and editing a sent message borrows the field, so the draft
 * from before returns when the edit ends. A chat that first gets its id keeps
 * the text typed before it had one.
 */
function useSessionDrafts(
  sessionId: string | null,
  editingId: string | null,
  draft: string,
  setDraft: (text: string) => void
): void {
  const previous = useRef(sessionId);
  const wasEditing = useRef(false);
  // While a sent message is edited the field is borrowed: the text waits in the store.
  useEffect(
    () =>
      onDraftHandedBack((handedTo, text) => {
        if (handedTo === previous.current && !wasEditing.current) setDraft(text);
      }),
    [setDraft]
  );
  useEffect(() => {
    const from = previous.current;
    previous.current = sessionId;
    if (from !== sessionId && (from !== null || composerDraftOf(sessionId) !== "")) {
      wasEditing.current = false;
      setDraft(composerDraftOf(sessionId));
    } else if (editingId !== null) {
      wasEditing.current = true;
    } else if (wasEditing.current) {
      wasEditing.current = false;
      setDraft(composerDraftOf(sessionId));
    } else {
      keepComposerDraft(sessionId, draft);
    }
  }, [sessionId, editingId, draft]);
}

/** The single-flight send: a failure keeps the draft and reports the reason. */
function useDraftSend(input: ComposerDraftInput, draft: string, clear: (sent: string) => void) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasContent = draft.trim().length > 0 || input.attachmentsReady > 0 || input.hasComments;
  const canSubmit = input.ready && !input.sendBlocked && !sending && hasContent;

  const send = async (): Promise<void> => {
    if (!canSubmit) return;
    if (input.onNeedModel) {
      input.onNeedModel();
      return;
    }
    if (input.attachmentsPending) {
      setError(uiText("chat.composer.attachmentsUploading"));
      return;
    }
    setSending(true);
    setError(null);
    const session = input.sessionId;
    forgetUnconfirmed(session);
    try {
      const result = await dispatchDraft(input.onSend, draft, input.commands, input.mcpServers);
      if (result.ok) {
        dropSentDraft(session, draft);
        clear(draft);
      } else if (result.remedy && input.onRemedy) input.onRemedy(result.remedy);
      else setError(result.reason ?? uiText("chat.composer.sendFailed"));
    } catch {
      setError(uiText("chat.composer.sendFailed"));
    } finally {
      setSending(false);
    }
  };
  return {
    sending,
    isEmpty: !hasContent,
    error,
    clearError: () => setError(null),
    send,
    sendable: canSubmit && !input.attachmentsPending
  };
}

export function useComposerDraft(input: ComposerDraftInput) {
  const { surface, commands, agents, inputRef } = input;
  const [draft, setDraft] = useState(() => composerDraftOf(input.sessionId));
  const [placeholder, setPlaceholder] = useState(() =>
    pickWhimsicalPlaceholder(surface, input.submitTopic)
  );
  // A leading `@` the agent palette can complete is an agent; any other `@` is a file.
  const agentQuery = agentMentionQuery(draft);
  const leadingAtIsAgent = agentQuery !== null && agentCompletions(agents, agentQuery).length > 0;
  const mention = useFileMention(input.onSearchFiles, draft, setDraft, inputRef, {
    leadingAtIsAgent
  });
  const slash = useSlashPalette(draft, commands, agents, surface);

  useEffect(() => {
    setPlaceholder(pickWhimsicalPlaceholder(surface, input.submitTopic));
  }, [surface, input.submitTopic]);

  const seed = input.seedDraft;
  const editingId = input.editing?.messageId ?? null;
  // Before the seed effect: a seed landing with a chat change wins over the swap.
  useSessionDrafts(input.sessionId, editingId, draft, setDraft);
  useEffect(() => {
    if (!seed || seed.nonce === 0) return;
    setDraft(seed.text);
    slash.reset();
    // A message opened for editing takes the caret at its end.
    if (editingId === null) return;
    const field = inputRef.current;
    field?.focus();
    field?.setSelectionRange(seed.text.length, seed.text.length);
  }, [seed]);

  const highlights = useMemo(() => composerHighlightTokens(draft), [draft]);

  const update = (value: string): void => {
    setDraft(value);
    mention.track(value);
    slash.reset();
  };

  const selectCommand = (command: ComposerCommandView): void => {
    setDraft(
      command.sigil === "@" ? insertAgentMention(command.id) : insertCommand(draft, command.id)
    );
    slash.reset(true);
  };

  // Text typed while the send was in flight is a new draft, not the sent one.
  const sender = useDraftSend(input, draft, (sent) => {
    setDraft((current) => (current === sent ? "" : current));
    slash.reset();
    setPlaceholder(pickWhimsicalPlaceholder(surface, input.submitTopic));
  });
  // The key handler outlives renders; it must call the latest send.
  const sendRef = useRef(sender.send);
  sendRef.current = sender.send;
  const recallKey = useMessageRecall({
    source: editingId === null ? input.recall : undefined,
    sessionId: input.sessionId,
    draft,
    setDraft: update,
    inputRef
  });

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (mention.onKeyDown(event)) return;
    if (slash.open && slashKey(event, slash, selectCommand)) return;
    if ((sender.isEmpty && promptKey(event, input)) || fieldKey(event, input)) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendRef.current();
      return;
    }
    if (!slash.open) recallKey(event);
  };

  /** The "+" menu's typing triggers: `/` opens the palette (empty draft), `#` a file reference. */
  const insertTrigger = (trigger: "/" | "#"): void => {
    const next =
      trigger === "/"
        ? draft.trim() === ""
          ? "/"
          : null
        : draft === "" || /\s$/.test(draft)
          ? `${draft}#`
          : `${draft} #`;
    if (next === null) return;
    update(next);
    inputRef.current?.focus();
  };

  /** A skill picked in the "+" menu is its `/skill-name` row: the one `selectCommand` path. */
  const invokeSkill = (skillId: string): void => {
    const skillCommand = commands.find((entry) => entry.skillId === skillId);
    if (skillCommand) selectCommand(skillCommand);
    inputRef.current?.focus();
  };

  /** The chosen leading `/command` as a chip (the palette is closed once arguments start), and its removal. */
  const lead = slash.query === null ? leadingCommand(draft, commands) : null;
  const command = lead
    ? {
        id: lead.id,
        detail: lead.detail || lead.label,
        onRemove: () => {
          update(draft.trimStart().replace(/^\/\S+\s*/, ""));
          inputRef.current?.focus();
        }
      }
    : null;

  return {
    draft,
    update,
    placeholder,
    onKeyDown,
    mention,
    slash: { open: slash.open, items: slash.items, active: slash.active, select: selectCommand },
    highlights,
    insertTrigger,
    invokeSkill,
    command,
    sending: sender.sending,
    error: sender.error,
    clearError: sender.clearError,
    sendable: sender.sendable,
    send: sender.send
  };
}
