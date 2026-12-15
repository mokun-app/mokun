/**
 * A wait of the testing library (`findBy…`, `waitFor`) ends as soon as the DOM
 * matches, which is before React has run the effects of that commit: a message
 * or click sent right then can miss a listener that is not attached yet. The
 * wait therefore also lasts until those effects have run.
 * One mechanism for all *.test.tsx: do not add sleeps or extra waits per test.
 */
import { configure, getConfig } from "@testing-library/react";
import { unstable_NormalPriority, unstable_scheduleCallback } from "scheduler";

/**
 * Resolves behind the work React has scheduled so far. React schedules effects
 * with this same priority, and equal priorities run in order; a lower one would
 * never get its turn in a component that keeps updating.
 */
function scheduledEffectsRan(): Promise<void> {
  return new Promise((resolve) => {
    unstable_scheduleCallback(unstable_NormalPriority, () => resolve());
  });
}

const { asyncWrapper } = getConfig();

configure({
  asyncWrapper: (wait) =>
    asyncWrapper(async () => {
      const result = await wait();
      await scheduledEffectsRan();
      return result;
    })
});
