/**
 * Installed-skill list state for `SkillsView`: load/reload, export and delete — one pending row at a time, failures surface as a
 * single error line and never flip the optimistic state.
 */

import { useCallback, useEffect, useState } from "react";
import type { SkillActions, SkillEntry } from "./skill-model.js";
import { uiText } from "../../i18n/ui-text.js";
import { useReloadOnChange } from "../../ui/primitives/use-reload-on-change.js";

type ExportSkill = ((skillId: string) => Promise<{ success: boolean; error?: string }>) | undefined;

export interface InstalledSkillsState {
  skills: SkillEntry[];
  loading: boolean;
  error: string | null;
  pending: string | null;
  reload: () => void;
  exportSkillPackage: (skill: SkillEntry) => void;
  removeSkill: (skill: SkillEntry) => void;
  /** A project's switch for one skill (`setSkillEnabled`); the row flips only once the runtime took it. */
  setProjectEnabled: (skill: SkillEntry, on: boolean) => void;
}

export function useInstalledSkills(
  actions: SkillActions,
  exportSkill: ExportSkill,
  /** Runtime `skillsVersion`: external and agent edits bump it, which re-lists. */
  skillsVersion?: number
): InstalledSkillsState {
  const [skills, setSkills] = useState<SkillEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void actions
      .list()
      .then((entries) => {
        if (!cancelled) {
          setSkills(entries);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError(uiText("skills.errors.load"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [actions]);

  const reload = useCallback((): void => {
    setLoading(true);
    void actions
      .list()
      .then((entries) => {
        setSkills(entries);
        setError(null);
      })
      .catch(() => setError(uiText("skills.errors.load")))
      .finally(() => setLoading(false));
  }, [actions]);

  useReloadOnChange(skillsVersion, reload);

  const exportSkillPackage = (skill: SkillEntry): void => {
    if (!exportSkill) return;
    setPending(skill.id);
    void exportSkill(skill.id)
      .then((result) => {
        if (!result.success)
          setError(result.error ?? uiText("skills.errors.export", { name: skill.name }));
      })
      .catch(() => setError(uiText("skills.errors.export", { name: skill.name })))
      .finally(() => setPending(null));
  };

  const removeSkill = (skill: SkillEntry): void => {
    if (pending !== null) return;
    setPending(skill.id);
    void actions
      .deleteSkill(skill.id)
      .then((ok) => {
        if (ok) {
          setSkills((prev) => prev.filter((entry) => entry.id !== skill.id));
          setError(null);
        } else {
          setError(uiText("skills.errors.delete", { name: skill.name }));
        }
      })
      .catch(() => setError(uiText("skills.errors.delete", { name: skill.name })))
      .finally(() => setPending(null));
  };

  const setProjectEnabled = (skill: SkillEntry, on: boolean): void => {
    if (pending !== null || !actions.setEnabled) return;
    setPending(skill.id);
    void actions
      .setEnabled(skill.id, on)
      .then((ok) => {
        if (ok) {
          setSkills((prev) =>
            prev.map((entry) => (entry.id === skill.id ? { ...entry, projectEnabled: on } : entry))
          );
          setError(null);
        } else {
          setError(uiText("skills.errors.update", { name: skill.name }));
        }
      })
      .catch(() => setError(uiText("skills.errors.update", { name: skill.name })))
      .finally(() => setPending(null));
  };

  return {
    skills,
    loading,
    error,
    pending,
    reload,
    exportSkillPackage,
    removeSkill,
    setProjectEnabled
  };
}
