/** The projects that decide a shell switch themselves, for the app's page; `load` is null elsewhere. */

import { useEffect, useState } from "react";
import type { ProjectShellOverrides } from "../../domain/shell-security.js";

const NONE: readonly ProjectShellOverrides[] = [];

export function useProjectShellOverrides(
  load: (() => Promise<ProjectShellOverrides[]>) | null,
  version: number
): readonly ProjectShellOverrides[] {
  const [projects, setProjects] = useState(NONE);
  useEffect(() => {
    if (!load) return;
    let live = true;
    // Without an answer the row stays away; the settings themselves do not depend on it.
    load().then(
      (next) => live && setProjects(next),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [load, version]);
  return load ? projects : NONE;
}
