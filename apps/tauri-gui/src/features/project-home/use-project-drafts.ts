/**
 * The name, purpose and instructions of the open project home: edited in place and saved as they are
 * edited (Swift `ProjectHomeModel`). A pause after the last keystroke writes the fields that changed
 * (only those, so a manifest edit an agent made meanwhile to another field survives); leaving the
 * section, the tab or the home writes at once. An empty name is never written.
 */

import { useCallback, useEffect, useRef, useState } from "react";

export type ProjectField = "name" | "summary" | "instructions";

export interface ProjectFields {
  name: string;
  summary: string;
  instructions: string;
}

export interface ProjectDrafts extends ProjectFields {
  edit: (field: ProjectField, value: string) => void;
  /** Writes what is edited now and waits for it. */
  flush: () => Promise<void>;
}

/** A pause after the last keystroke. @provenance design (the Mac client's `MokunTiming.saveDebounce`) */
export const PROJECT_SAVE_DEBOUNCE_MS = 400;

const FIELDS: readonly ProjectField[] = ["name", "summary", "instructions"];

export function useProjectDrafts(input: {
  /** What the runtime holds now (the record plus the loaded detail). */
  stored: ProjectFields;
  save: (changes: Partial<ProjectFields>) => Promise<void>;
  debounceMs?: number;
}): ProjectDrafts {
  const { stored, debounceMs = PROJECT_SAVE_DEBOUNCE_MS } = input;
  const [drafts, setDrafts] = useState<ProjectFields>(stored);
  const edited = useRef(new Set<ProjectField>());
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const saveRef = useRef(input.save);
  saveRef.current = input.save;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const writing = useRef<Promise<void>>(Promise.resolve());

  // Fields the person is not in the middle of editing follow the runtime's record.
  useEffect(() => {
    setDrafts((current) => {
      const next = { ...current };
      for (const field of FIELDS) if (!edited.current.has(field)) next[field] = stored[field];
      return FIELDS.every((field) => next[field] === current[field]) ? current : next;
    });
  }, [stored.name, stored.summary, stored.instructions]);

  const write = useCallback((): Promise<void> => {
    writing.current = writing.current.then(async () => {
      const current = draftsRef.current;
      const sent: Partial<ProjectFields> = {};
      for (const field of FIELDS) {
        if (!edited.current.has(field)) continue;
        if (field === "name" && current.name.trim().length === 0) continue;
        sent[field] = field === "name" ? current.name.trim() : current[field];
      }
      if (Object.keys(sent).length === 0) return;
      try {
        await saveRef.current(sent);
      } catch {
        return;
      }
      // A field typed into while the write was in flight stays edited and is written next.
      for (const field of Object.keys(sent) as ProjectField[]) {
        const now = field === "name" ? draftsRef.current.name.trim() : draftsRef.current[field];
        if (now === sent[field]) edited.current.delete(field);
      }
    });
    return writing.current;
  }, []);

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const nameEmpty = edited.current.has("name") && draftsRef.current.name.trim().length === 0;
    await write();
    // Leaving the field with an empty name falls back to the stored one.
    if (nameEmpty) {
      edited.current.delete("name");
      setDrafts((current) => ({ ...current, name: stored.name }));
    }
  }, [write, stored.name]);

  const edit = useCallback(
    (field: ProjectField, value: string): void => {
      if (draftsRef.current[field] === value) return;
      edited.current.add(field);
      setDrafts((current) => ({ ...current, [field]: value }));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        void write();
      }, debounceMs);
    },
    [write, debounceMs]
  );

  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => void flushRef.current(), []);

  return { ...drafts, edit, flush };
}
