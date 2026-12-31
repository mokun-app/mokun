/**
 * The chat's composer before a chat exists (a project's home, the Code start
 * view): the same `Composer` with the queue and stop button taken out. What is
 * picked here is only held: the model and thinking pick, and the files staged
 * with the paperclip, paste or drop, and in Code whether the chat gets a git
 * worktree of its own. Sending hands the whole `StartRequest` to
 * the host, which creates the chat, applies the pick, uploads the files into
 * it and sends the first message. A host that rejects keeps the draft and the
 * staged files and shows why.
 */

import { useMemo, useRef, useState, type JSX, type ReactNode } from "react";
import type { NativeAttachmentGrant } from "../../application/attachment-controller.js";
import type { AttachmentDraft } from "../../application/attachment-store.js";
import type { StagedAttachment, StartChoice, StartRequest } from "../../application/start-chat.js";
import type { ComposerSurface } from "../../domain/composer-commands.js";
import type { WorktreePick } from "../../domain/session-worktree.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { DropFilesOverlay } from "./DropFilesOverlay.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { Composer, type ComposerProps, type ComposerSendResult } from "./Composer.js";
import { useStagedAttachments } from "./use-staged-attachments.js";
import { WorktreeStartPicker } from "./WorktreeStartPicker.js";

/** What the app wires into every start composer: the pickers the chat's composer has. */
export type StartComposerPort = Pick<
  ComposerProps,
  | "activeModel"
  | "activeProvider"
  | "availableModels"
  | "modelOptions"
  | "thinkingVariants"
  | "thinkingMode"
  | "onOpenProviders"
  | "onLoadSkills"
  | "onLoadMcpServers"
  | "onOpenSkills"
  | "onOpenMcp"
  | "commands"
  | "capabilities"
  | "showTokenCounts"
> & {
  /** The native multi-file picker (grants, no bytes); absent in a browser, which falls back to an input. */
  pickAttachments?: (() => Promise<NativeAttachmentGrant[]>) | undefined;
  /** Code: the chat may get a worktree of its own; the rest is the project folder's, where known. */
  worktree?: { branch: string | null; uncommittedFiles?: number | undefined } | undefined;
};

export interface StartComposerProps {
  mode: ThemeMode;
  surface: ComposerSurface;
  port?: StartComposerPort | undefined;
  /** The empty field's hint (a project's "Start a chat in …"). */
  placeholder?: string | undefined;
  /** A prompt handed over from another tab. */
  seed?: string | undefined;
  /** In the bar's mode slot (the Code start's folder chip). */
  barSlot?: ReactNode;
  /** Sending is off; the page already says why, so the composer repeats nothing. */
  blocked?: boolean | undefined;
  /** Starts the chat; rejects to keep the draft and the staged files. */
  onStart: (request: StartRequest) => Promise<void>;
}

const noCancel = async (): Promise<void> => {};

function draftOf(item: StagedAttachment): AttachmentDraft {
  return { clientId: item.id, label: item.label, status: "ready" };
}

/** The bar's mode slot: the host's own control, then where the chat will work. */
function useStartBarSlot(props: StartComposerProps) {
  const [pick, setPick] = useState<WorktreePick | null>(null);
  const offered = props.port?.worktree;
  // Without a folder there is nothing to branch.
  if (!offered || props.blocked) return { slot: props.barSlot, pick: null };
  return {
    pick,
    slot: (
      <>
        {props.barSlot}
        <WorktreeStartPicker
          mode={props.mode}
          branch={offered.branch}
          uncommittedFiles={offered.uncommittedFiles}
          pick={pick}
          onPick={setPick}
        />
      </>
    )
  };
}

export function StartComposer(props: StartComposerProps): JSX.Element {
  const { blocked, onStart, port } = props;
  const [choice, setChoice] = useState<StartChoice>({});
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const seedDraft = useMemo(
    () => (props.seed ? { text: props.seed, nonce: 1 } : null),
    [props.seed]
  );
  const files = useStagedAttachments(sectionRef, blocked, port?.pickAttachments);
  const bar = useStartBarSlot(props);

  const onSend = async (
    text: string,
    options?: StartRequest["options"]
  ): Promise<ComposerSendResult> => {
    try {
      await onStart({
        text: text.trim(),
        options,
        choice: choice.model || choice.thinking ? choice : undefined,
        ...(bar.pick ? { worktree: bar.pick } : {}),
        staged: files.staged
      });
      files.clear();
      return { ok: true, queued: false };
    } catch (cause) {
      return { ok: false, queued: false, reason: unknownErrorMessage(cause) };
    }
  };
  const { pickAttachments: _pick, worktree: _worktree, ...composerPort } = port ?? {};
  // What was picked here shows in place of the app's setting until the chat applies it.
  const model = choice.model?.id ?? port?.activeModel;
  const provider = choice.model ? choice.model.provider : port?.activeProvider;
  const thinking = choice.thinking ?? port?.thinkingMode;
  const held = {
    ...(model !== undefined ? { activeModel: model } : {}),
    ...(provider !== undefined ? { activeProvider: provider } : {}),
    ...(thinking !== undefined ? { thinkingMode: thinking } : {})
  };
  return (
    <div ref={sectionRef} style={{ width: "100%" }} {...files.drop.dropProps}>
      {files.drop.dragActive ? <DropFilesOverlay mode={props.mode} /> : null}
      <input
        ref={files.fileInput}
        type="file"
        multiple
        aria-label={uiText("chat.view.attachFiles")}
        style={{ display: "none" }}
        onChange={(event) => {
          const picked = event.target.files ? Array.from(event.target.files) : [];
          if (files.fileInput.current) files.fileInput.current.value = "";
          if (picked.length > 0) files.stageFiles(picked);
        }}
      />
      <Composer
        mode={props.mode}
        surface={props.surface}
        ready
        sendBlocked={Boolean(blocked)}
        generating={false}
        onSend={onSend}
        onCancel={noCancel}
        seedDraft={seedDraft}
        placeholder={props.placeholder}
        modeSlot={bar.slot}
        {...composerPort}
        {...held}
        onSelectModel={(id, provider) =>
          setChoice((current) => ({ ...current, model: { id, provider } }))
        }
        onSelectThinkingMode={(thinking) => setChoice((current) => ({ ...current, thinking }))}
        onAttach={files.attach}
        onPasteFiles={files.stageFiles}
        attachments={files.staged.map(draftOf)}
        attachmentsReady={files.staged.length}
        attachmentActions={{ retry: () => {}, remove: files.remove }}
      />
    </div>
  );
}
