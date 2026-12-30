/**
 * The files of a composer whose chat does not exist yet: picked, pasted or
 * dropped, held until the send that creates the chat uploads them.
 */

import { useRef, useState, type RefObject } from "react";
import type { NativeAttachmentGrant } from "../../application/attachment-controller.js";
import type { StagedAttachment } from "../../application/start-chat.js";
import { showToast } from "../../application/toast-store.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { useChatFileDrop } from "./use-chat-file-drop.js";

let stagedCounter = 0;

export function useStagedAttachments(
  sectionRef: RefObject<HTMLDivElement | null>,
  blocked: boolean | undefined,
  /** The native multi-file picker; absent in a browser, which falls back to `fileInput`. */
  pick: (() => Promise<NativeAttachmentGrant[]>) | undefined
) {
  const [staged, setStaged] = useState<StagedAttachment[]>([]);
  const fileInput = useRef<HTMLInputElement | null>(null);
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
  const drop = useChatFileDrop(sectionRef, !blocked, {
    onFiles: stageFiles,
    onReject: (_label, reason) => showToast(reason, { isError: true }),
    onGrants: pick ? stageGrants : undefined
  });
  const attach = (): void => {
    if (!pick) {
      fileInput.current?.click();
      return;
    }
    pick().then(stageGrants, (cause: unknown) =>
      showToast(unknownErrorMessage(cause), { isError: true })
    );
  };
  return {
    staged,
    fileInput,
    drop,
    attach,
    stageFiles,
    clear: (): void => setStaged([]),
    remove: (id: string): void => setStaged((current) => current.filter((item) => item.id !== id))
  };
}
