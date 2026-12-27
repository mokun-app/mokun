/**
 * The Advanced pane's read-only counters. They move with the stream, so they
 * subscribe to their three scalars here instead of the app root passing them
 * down (which re-rendered the whole shell per patch).
 */

import type { JSX } from "react";
import { useChatSelector } from "../application/chat-store-hooks.js";
import {
  DevelopersDisclosure,
  HarnessDiagnosticsCard,
  RuntimeOwnershipCard,
  TaskBudgetCard
} from "../features/settings/AdvancedDiagnostics.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { useChatStore } from "./AppProviders.js";
import type { ChatStoreView } from "../application/chat-store.js";

function diagnosticScalars(view: ChatStoreView) {
  const { harnessObservability, taskBudget, usageLedger } = view.stream.scalars;
  return { harnessObservability, taskBudget, usageLedger };
}

function sameDiagnostics(
  a: ReturnType<typeof diagnosticScalars>,
  b: ReturnType<typeof diagnosticScalars>
): boolean {
  return (
    Object.is(a.harnessObservability, b.harnessObservability) &&
    Object.is(a.taskBudget, b.taskBudget) &&
    Object.is(a.usageLedger, b.usageLedger)
  );
}

export function LiveDeveloperDiagnostics({ mode }: { mode: ThemeMode }): JSX.Element {
  const store = useChatStore();
  const scalars = useChatSelector(store, diagnosticScalars, sameDiagnostics);
  const attached = useChatSelector(store, (view) => view.runtimeAttached);
  return (
    <DevelopersDisclosure mode={mode}>
      {attached ? <RuntimeOwnershipCard mode={mode} /> : null}
      <HarnessDiagnosticsCard mode={mode} observability={scalars.harnessObservability} />
      <TaskBudgetCard
        mode={mode}
        taskBudget={scalars.taskBudget}
        usageLedger={scalars.usageLedger}
      />
    </DevelopersDisclosure>
  );
}
