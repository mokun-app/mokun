/**
 * The jobs of the open design's elements (`design-element-jobs.ts`), kept beside the select mode
 * (`use-design-select.ts`): a quick edit's request is the job while it is open, and what it came to
 * stays on the element until the user moves on. A job that is still being asked for owns the
 * `AbortController` Cancel pulls.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ElementJob } from "./design-element-jobs.js";

export interface ElementJobs {
  /** The jobs of the shown page, oldest first. */
  jobs: readonly ElementJob[];
  /** Starts a job that is being asked for; `signal` aborts the request. */
  begin: (job: Pick<ElementJob, "pageKey" | "selectors" | "name">) => {
    id: number;
    signal: AbortSignal;
  };
  /** The request ended without a result to show (cancelled, refused, no longer applies). */
  end: (id: number) => void;
  /** The request came to a result the element keeps showing. */
  settle: (id: number, result: { phase: "turn" } | { phase: "changed"; runId: string }) => void;
  /** Cancel: aborts a request still open, or stops the turn the sentence became. */
  cancel: (id: number) => void;
  /** The next click, pick or step on the page: "Changed by Mokun" goes. */
  clearChanged: () => void;
}

export function useElementJobs(input: {
  pageKey: string | null;
  /** The chat is generating: a `turn` job ends when that stops. */
  working: boolean;
  /** The chat's own stop. */
  stopTurn: () => void;
}): ElementJobs {
  const [all, setAll] = useState<ElementJob[]>([]);
  const aborts = useRef(new Map<number, AbortController>());
  const generated = useRef(new Set<number>());
  const counter = useRef(0);
  const stopTurn = useRef(input.stopTurn);
  stopTurn.current = input.stopTurn;
  const latest = useRef(all);
  latest.current = all;

  const end = useCallback((id: number): void => {
    aborts.current.delete(id);
    generated.current.delete(id);
    setAll((prev) => prev.filter((job) => job.id !== id));
  }, []);

  // A turn is over once the chat that was generating when it started has stopped.
  const turns = all.filter((job) => job.phase === "turn");
  useEffect(() => {
    for (const job of turns) {
      if (input.working) generated.current.add(job.id);
      else if (generated.current.has(job.id)) end(job.id);
    }
    // `turns` is derived from `all`; the generating flag and the jobs decide.
  }, [input.working, all, end]);

  const begin = useCallback<ElementJobs["begin"]>((job) => {
    counter.current += 1;
    const id = counter.current;
    const controller = new AbortController();
    aborts.current.set(id, controller);
    setAll((prev) => [...prev, { ...job, id, phase: "working" }]);
    return { id, signal: controller.signal };
  }, []);
  const settle = useCallback<ElementJobs["settle"]>((id, result) => {
    aborts.current.delete(id);
    setAll((prev) => prev.map((job) => (job.id === id ? { ...job, ...result } : job)));
  }, []);
  const cancel = useCallback(
    (id: number): void => {
      const phase = latest.current.find((job) => job.id === id)?.phase;
      if (phase === "working") aborts.current.get(id)?.abort();
      else if (phase === "turn") {
        stopTurn.current();
        end(id);
      }
    },
    [end]
  );
  const clearChanged = useCallback(
    (): void =>
      setAll((prev) =>
        prev.some((job) => job.phase === "changed")
          ? prev.filter((job) => job.phase !== "changed")
          : prev
      ),
    []
  );
  const jobs = useMemo(
    () => all.filter((job) => job.pageKey === input.pageKey),
    [all, input.pageKey]
  );
  return { jobs, begin, end, settle, cancel, clearChanged };
}
