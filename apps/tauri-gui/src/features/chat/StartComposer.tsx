/**
 * The chat's composer before a chat exists (a project's home, the Code start
 * view): the same `Composer` with the queue and stop button taken out. What is
 * picked here is only held: the model and thinking pick, and the files staged
 * with the paperclip, paste or drop. Sending hands the whole `StartRequest` to
 * the host, which creates the chat, applies the pick, uploads the files into
 * it and sends the first message. A host that rejects keeps the draft and the
 * staged files and shows why.
 */

import { useMemo, useRef, useState, type JSX, type ReactNode } from "react";
import type { NativeAttachmentGrant } from "../../application/attachment-controller.js";
import type { AttachmentDraft } from "../../application/attachment-store.js";
import type { StagedAttachment, StartChoice, StartRequest } from "../../application/start-chat.js";
import { showToast } from "../../application/toast-store.js";
import type { ComposerSurface } from "../../domain/composer-commands.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { DropFilesOverlay } from "./DropFilesOverlay.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { Composer, type ComposerProps, type ComposerSendResult } from "./Composer.js";
import { useChatFileDrop } from "./use-chat-file-drop.js";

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
let stagedCounter = 0;

function draftOf(item: StagedAttachment): AttachmentDraft {
  return { clientId: item.id, label: item.label, status: "ready" };
}

export function StartComposer(props: StartComposerProps): JSX.Element {
  const { blocked, onStart, port } = props;
  const [choice, setChoice] = useState<StartChoice>({});
  const [staged, setStaged] = useState<StagedAttachment[]>([]);
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const seedDraft = useMemo(
    () => (props.seed ? { text: props.seed, nonce: 1 } : null),
    [props.seed]
  );
  const stage = (items: Array<Omit<StagedAttachment, "id">>): void =>
    setStaged((current) => [
      ...current,
      ...items.map((item) => ({ ...item, id: `staged-${(stagedCounter += 1)}` }))
    ]);
  const stageFiles = (files: File[]): void =>
    stage(
      files.map((file) => ({
        label: file.name || uiText("app.domain.attachments.pastedFile"),
        file
      }))
    );
  const stageGrants = (grants: readonly NativeAttachmentGrant[]): void =>
    stage(grants.map((grant) => ({ label: grant.name, grant })));
  const pick = port?.pickAttachments;
  const drop = useChatFileDrop(sectionRef, !blocked, {
    onFiles: stageFiles,
    onReject: (_label, reason) => showToast(reason, { isError: true }),
    onGrants: pick ? stageGrants : undefined
  });
  const onAttach = (): void => {
    if (!pick) {
      fileInput.current?.click();
      return;
    }
    pick().then(stageGrants, (cause: unknown) =>
      showToast(unknownErrorMessage(cause), { isError: true })
    );
  };

  const onSend = async (
    text: string,
    options?: StartRequest["options"]
  ): Promise<ComposerSendResult> => {
    try {
      await onStart({
        text: text.trim(),
        options,
        choice: choice.model || choice.thinking ? choice : undefined,
        staged
      });
      setStaged([]);
      return { ok: true, queued: false };
    } catch (cause) {
      return { ok: false, queued: false, reason: unknownErrorMessage(cause) };
    }
  };
  const { pickAttachments: _pick, ...composerPort } = port ?? {};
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
    <div ref={sectionRef} style={{ width: "100%" }} {...drop.dropProps}>
      {drop.dragActive ? <DropFilesOverlay mode={props.mode} /> : null}
      <input
        ref={fileInput}
        type="file"
        multiple
        aria-label={uiText("chat.view.attachFiles")}
        style={{ display: "none" }}
        onChange={(event) => {
          const files = event.target.files ? Array.from(event.target.files) : [];
          if (fileInput.current) fileInput.current.value = "";
          if (files.length > 0) stageFiles(files);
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
        modeSlot={props.barSlot}
        {...composerPort}
        {...held}
        onSelectModel={(id, provider) =>
          setChoice((current) => ({ ...current, model: { id, provider } }))
        }
        onSelectThinkingMode={(thinking) => setChoice((current) => ({ ...current, thinking }))}
        onAttach={onAttach}
        onPasteFiles={stageFiles}
        attachments={staged.map(draftOf)}
        attachmentsReady={staged.length}
        attachmentActions={{
          retry: () => {},
          remove: (id) => setStaged((current) => current.filter((item) => item.id !== id))
        }}
      />
    </div>
  );
}
