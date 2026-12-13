/**
 * The Mokun job on the shown design page (improve): the chip above the design
 * chat's field. The job list and its waiting rules are `designJobs`
 * (`design-preview-menus.ts`); the run goes through the runtime's design
 * actions.
 */

import type { ReactNode } from "react";
import { DesignJobChips } from "../features/design/DesignJobChips.js";
import { designJobs } from "../features/design/design-preview-menus.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { DesignPageTarget, DesignPreviewActions } from "./use-design-preview-actions.js";

export interface DesignJobs {
  /** The chips for the composer's empty field; null: no page is shown. */
  chips: ReactNode;
}

export function useDesignJobs(input: {
  theme: ThemeMode;
  /** The page on screen; null: no jobs. */
  target: DesignPageTarget | null;
  actions: Pick<DesignPreviewActions, "request">;
  /** A run is going. */
  busy: boolean;
  /** Why the jobs on the page wait (an earlier version is shown). */
  blocked: string | null;
}): DesignJobs {
  const { theme, target, actions } = input;
  if (!target) return { chips: null };
  const jobs = designJobs({
    busy: input.busy,
    blocked: input.blocked,
    improve: () => actions.request("improve", target)
  });
  return { chips: <DesignJobChips mode={theme} jobs={jobs} blocked={input.blocked} /> };
}
