/**
 * A code workspace's instruction file for its home (Swift `CodeInstructionFileOpener` +
 * `WorkspaceInstructionFile.preview`): the text of the file the recents found, "Open in editor"
 * through the attached runtime's editor (else the system's), and "Add instructions" creating an
 * empty AGENTS.md. Reading and creating need the runtime in front; without it the home only
 * names the file.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { instructionExcerpt } from "../features/project-home/project-home-model.js";
import { createWorkspaceFileIO } from "./workspace-file-io.js";

export const NEW_INSTRUCTION_FILE = "AGENTS.md";

export interface InstructionFile {
  /** The file's name: the recorded one, or the one just created. */
  name: string | undefined;
  /** Its text, when the runtime in front could read it. */
  text: string | null;
  excerpt: { text: string; isCut: boolean } | null;
  open: () => void;
  /** Creates an empty file and opens it; absent while no runtime is attached. */
  create: (() => void) | undefined;
}

export function useInstructionFile(input: {
  chatStore: ChatStore;
  connected: boolean;
  root: string;
  recorded: string | undefined;
  openEditorFile: (relativePath: string) => void;
  openExternal: (relativePath: string) => void;
}): InstructionFile {
  const { chatStore, connected, root, recorded, openEditorFile, openExternal } = input;
  const [created, setCreated] = useState<{ root: string; name: string } | null>(null);
  const name = recorded ?? (created?.root === root ? created.name : undefined);
  const io = useMemo(() => createWorkspaceFileIO(chatStore), [chatStore]);
  const [read, setRead] = useState<{ key: string; text: string | null } | null>(null);
  const key = `${root}\n${name ?? ""}`;
  useEffect(() => {
    if (!connected || !name) return;
    let current = true;
    void io.readFile(name).then(
      (outcome) => {
        if (current) setRead({ key, text: outcome.ok ? outcome.content : null });
      },
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [io, connected, name, key]);
  const text = connected && read?.key === key ? read.text : null;
  const excerpt = useMemo(() => (text === null ? null : instructionExcerpt(text)), [text]);

  const open = useCallback((): void => {
    if (!name) return;
    if (connected) openEditorFile(name);
    else openExternal(name);
  }, [name, connected, openEditorFile, openExternal]);
  const create = useCallback((): void => {
    const opened = (): void => {
      setCreated({ root, name: NEW_INSTRUCTION_FILE });
      openEditorFile(NEW_INSTRUCTION_FILE);
    };
    void io.fileOperation("createFile", NEW_INSTRUCTION_FILE).then(async (outcome) => {
      // A file that already exists is the one to open.
      if (outcome.ok || (await io.readFile(NEW_INSTRUCTION_FILE)).ok) opened();
    });
  }, [io, root, openEditorFile]);
  return { name, text, excerpt, open, create: connected ? create : undefined };
}
