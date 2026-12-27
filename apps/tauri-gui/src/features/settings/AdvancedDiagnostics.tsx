/**
 * Advanced › "For developers" disclosure with the Diagnostics + Task Budget
 * sections — Swift `advancedSection` read-only counters. Values come from the live stream scalars
 * (`harnessObservability`, `taskBudget`, `usageLedger`); provider-reported
 * currency/token honesty reuses `domain/usage-honesty.ts`.
 */

import { Disclosure } from "../../ui/primitives/Disclosure.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import type { JSX, ReactNode } from "react";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { type ThemeMode } from "../../ui/theme/tokens.js";
import { tokenPair, usageCostDisplay } from "../../domain/usage-honesty.js";
import { SettingsCaption, SettingsCounterRow } from "./settings-controls.js";
import { uiText } from "../../i18n/ui-text.js";
import { asRecord } from "../../domain/is-record.js";

function num(source: Record<string, unknown> | null, key: string): number {
  const value = source?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function HarnessDiagnosticsCard({
  mode,
  observability
}: {
  mode: ThemeMode;
  observability: unknown;
}): JSX.Element {
  const obs = asRecord(observability);
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("settings.diagnostics.title")}
      subtitle={uiText("settings.diagnostics.subtitle")}
    >
      {obs ? (
        <>
          <SettingsCounterRow
            mode={mode}
            label={uiText("settings.diagnostics.normalizations")}
            value={num(obs, "normalizations")}
          />
          <SettingsCounterRow
            mode={mode}
            label={uiText("settings.diagnostics.fidelityWarnings")}
            value={num(obs, "fidelityWarnings")}
          />
          <SettingsCounterRow
            mode={mode}
            label={uiText("settings.diagnostics.demotions")}
            value={num(obs, "demotions")}
          />
          <SettingsCounterRow
            mode={mode}
            label={uiText("settings.diagnostics.rollbacks")}
            value={num(obs, "rollbacks")}
          />
          <SettingsCounterRow
            mode={mode}
            label={uiText("settings.diagnostics.recoveryEvents")}
            value={num(obs, "recoveryEvents")}
          />
          <SettingsCounterRow
            mode={mode}
            label={uiText("settings.diagnostics.verdicts")}
            value={`${num(obs, "verdictsSteer")} / ${num(obs, "verdictsRecoverableBlock")} / ${num(obs, "verdictsDeny")}`}
          />
        </>
      ) : (
        <SettingsCaption mode={mode}>{uiText("settings.diagnostics.disconnected")}</SettingsCaption>
      )}
    </SettingsPaneCard>
  );
}

export function TaskBudgetCard({
  mode,
  taskBudget,
  usageLedger
}: {
  mode: ThemeMode;
  taskBudget: unknown;
  usageLedger: unknown;
}): JSX.Element {
  const budget = asRecord(taskBudget);
  const ledger = asRecord(usageLedger);
  const thisSubmit = asRecord(ledger?.thisSubmit);
  const session = asRecord(ledger?.session);
  const submitCost = usageCostDisplay(thisSubmit?.costUsd, thisSubmit?.costEstimated);
  const activeMs = typeof budget?.activeMs === "number" ? budget.activeMs : null;
  const minutes = activeMs === null ? null : Math.floor(activeMs / 60_000);
  const incomplete = session?.incomplete === true;
  const sessionTokens = session ? tokenPair(session.promptTokens, session.completionTokens) : null;
  const sessionCost = !incomplete
    ? usageCostDisplay(session?.costUsd, session?.costEstimated, "session")
    : null;
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("settings.budget.title")}
      subtitle={uiText("settings.budget.subtitle")}
    >
      {budget ? (
        <>
          <SettingsCounterRow
            mode={mode}
            label={uiText("settings.budget.thisSubmit")}
            value={uiText("settings.budget.tokenSplit", {
              total: num(budget, "totalTokens"),
              prompt: num(budget, "promptTokens"),
              completion: num(budget, "completionTokens")
            })}
          />
          <SettingsCounterRow
            mode={mode}
            label={uiText("settings.budget.turns")}
            value={num(budget, "turns")}
          />
          {minutes !== null ? (
            <SettingsCounterRow
              mode={mode}
              label={uiText("settings.budget.workTime")}
              value={
                minutes === 0
                  ? uiText("settings.budget.underMinute")
                  : uiText("settings.budget.minutes", { minutes })
              }
            />
          ) : null}
        </>
      ) : (
        <EmptyState compact mode={mode} text={uiText("settings.budget.empty")} />
      )}
      {submitCost ? (
        <SettingsCounterRow
          mode={mode}
          label={submitCost.label}
          value={submitCost.value}
          hint={submitCost.hint}
        />
      ) : null}
      {session && incomplete ? (
        <SettingsCaption mode={mode}>
          {typeof session.incompleteReason === "string" && session.incompleteReason.length > 0
            ? session.incompleteReason
            : uiText("settings.budget.incomplete")}
        </SettingsCaption>
      ) : sessionTokens ? (
        <SettingsCounterRow
          mode={mode}
          label={uiText("settings.budget.thisSession")}
          value={sessionTokens}
        />
      ) : null}
      {sessionCost ? (
        <SettingsCounterRow
          mode={mode}
          label={sessionCost.label}
          value={sessionCost.value}
          hint={sessionCost.hint}
        />
      ) : null}
    </SettingsPaneCard>
  );
}

/** Said only of a runtime this app did not start itself. */
export function RuntimeOwnershipCard({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <SettingsPaneCard mode={mode} title={uiText("settings.diagnostics.runtime")}>
      <SettingsCaption mode={mode}>
        {uiText("settings.diagnostics.startedByOtherClient")}
      </SettingsCaption>
    </SettingsPaneCard>
  );
}

/** Swift `DisclosureGroup { … } label: { Text("For developers") }`, collapsed. */
export function DevelopersDisclosure({
  mode,
  children
}: {
  mode: ThemeMode;
  children: ReactNode;
}): JSX.Element {
  return (
    <Disclosure mode={mode} title={uiText("settings.diagnostics.forDevelopers")}>
      {children}
    </Disclosure>
  );
}
