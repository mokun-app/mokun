/**
 * Skill detail state — Swift `SkillDetailViewModel`: list the skill's files,
 * open SKILL.md (else the first file), read the selected file. File reads carry a generation token so a late reply for an older
 * selection never wins; unmount/skill change cancels everything.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { SkillActions } from "./skill-model.js";
import {
  defaultSkillFile,
  type SkillFileContent,
  type SkillFileNode
} from "./skill-files-model.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SkillDetailState {
  files: SkillFileNode[];
  selectedPath: string | null;
  file: SkillFileContent | null;
  loadingFiles: boolean;
  loadingFile: boolean;
  error: string | null;
  select: (node: SkillFileNode) => void;
  dismissError: () => void;
}

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function useSkillDetail(
  actions: Pick<SkillActions, "listFiles" | "readFile">,
  skillId: string
): SkillDetailState {
  const [files, setFiles] = useState<SkillFileNode[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [file, setFile] = useState<SkillFileContent | null>(null);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [loadingFile, setLoadingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const select = useCallback(
    (node: SkillFileNode): void => {
      if (node.isDirectory || !actions.readFile) return;
      const current = ++generation.current;
      setSelectedPath(node.relativePath);
      setFile(null);
      setLoadingFile(true);
      setError(null);
      actions
        .readFile(skillId, node.relativePath)
        .then((content) => {
          if (current !== generation.current) return;
          if (content) setFile(content);
          else setError(uiText("skills.detail.fileGone"));
        })
        .catch((reason: unknown) => {
          if (current === generation.current)
            setError(message(reason, uiText("skills.detail.readFailed")));
        })
        .finally(() => {
          if (current === generation.current) setLoadingFile(false);
        });
    },
    [actions, skillId]
  );

  useEffect(() => {
    let cancelled = false;
    generation.current += 1;
    setFiles([]);
    setSelectedPath(null);
    setFile(null);
    setLoadingFiles(true);
    const listFiles = actions.listFiles;
    if (!listFiles) {
      setLoadingFiles(false);
      return;
    }
    listFiles(skillId)
      .then((loaded) => {
        if (cancelled) return;
        setFiles(loaded);
        const initial = defaultSkillFile(loaded);
        if (initial) select(initial);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(message(reason, uiText("skills.detail.listFailed")));
      })
      .finally(() => {
        if (!cancelled) setLoadingFiles(false);
      });
    return () => {
      cancelled = true;
      generation.current += 1;
    };
  }, [actions, skillId, select]);

  return {
    files,
    selectedPath,
    file,
    loadingFiles,
    loadingFile,
    error,
    select,
    dismissError: () => setError(null)
  };
}
