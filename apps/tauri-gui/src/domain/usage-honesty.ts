/**
 * Usage honesty display helpers — mirrors Swift `UsageHonestyFormat`.
 * Currency only for a finite runtime cost (provider-reported, or a list-price
 * estimate flagged `costEstimated`); never invent USD.
 */
import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";
import { formatLocale } from "./ui-locale.js";

export function providerReportedUsd(cost: unknown): string | null {
  if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0) return null;
  return new Intl.NumberFormat(formatLocale, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4
  }).format(cost);
}

export const ESTIMATED_COST_HINT = uiText("app.domain.usage.estimatedHint");

/** One cost row: provider-reported, or a runtime list-price estimate (`costEstimated`). */
export interface UsageCostDisplay {
  label: string;
  value: string;
  /** Tooltip for an estimate; null for a provider-reported cost. */
  hint: string | null;
}

/**
 * Mirrors Swift `UsageHonestyFormat.costDisplay`. The runtime decides whether
 * a cost exists and whether it is an estimate; the client never computes prices.
 */
export function usageCostDisplay(
  cost: unknown,
  estimated: unknown,
  scope: "submit" | "session" = "submit"
): UsageCostDisplay | null {
  const usd = providerReportedUsd(cost);
  if (usd === null) return null;
  const session = scope === "session";
  return estimated === true
    ? {
        label: session
          ? uiText("app.domain.usage.estimatedSession")
          : uiText("app.domain.usage.estimated"),
        value: `≈ ${usd}`,
        hint: ESTIMATED_COST_HINT
      }
    : {
        label: session
          ? uiText("app.domain.usage.reportedSession")
          : uiText("app.domain.usage.reported"),
        value: usd,
        hint: null
      };
}

export function tokenPair(prompt: unknown, completion: unknown): string | null {
  if (typeof prompt !== "number" || typeof completion !== "number") return null;
  if (!Number.isFinite(prompt) || !Number.isFinite(completion)) return null;
  return uiText("app.domain.usage.tokenPair", { total: prompt + completion, prompt, completion });
}

export interface UsageHonestyRows {
  submitTokens: string | null;
  submitCost: UsageCostDisplay | null;
  sessionTokens: string | null;
  sessionCost: UsageCostDisplay | null;
  sessionIncomplete: string | null;
}

/** Build Overview Usage rows from live `taskBudget` + `usageLedger` scalars. */
export function usageHonestyRows(taskBudget: unknown, usageLedger: unknown): UsageHonestyRows {
  const budget = isRecord(taskBudget) ? taskBudget : null;
  const ledger = isRecord(usageLedger) ? usageLedger : null;
  const thisSubmit = ledger && isRecord(ledger.thisSubmit) ? ledger.thisSubmit : null;
  const session = ledger && isRecord(ledger.session) ? ledger.session : null;

  const totalTokens =
    typeof budget?.totalTokens === "number" && Number.isFinite(budget.totalTokens)
      ? budget.totalTokens
      : null;

  const incomplete = session?.incomplete === true;
  const incompleteReason =
    typeof session?.incompleteReason === "string" && session.incompleteReason.length > 0
      ? session.incompleteReason
      : uiText("app.domain.usage.incomplete");

  return {
    submitTokens:
      totalTokens !== null
        ? String(totalTokens >= 1_000 ? `${Math.round(totalTokens / 1_000)}k` : totalTokens)
        : null,
    submitCost: usageCostDisplay(thisSubmit?.costUsd, thisSubmit?.costEstimated),
    sessionIncomplete: incomplete ? incompleteReason : null,
    sessionTokens: incomplete ? null : tokenPair(session?.promptTokens, session?.completionTokens),
    sessionCost: incomplete
      ? null
      : usageCostDisplay(session?.costUsd, session?.costEstimated, "session")
  };
}

export function hasUsageHonesty(rows: UsageHonestyRows): boolean {
  return Boolean(
    rows.submitTokens ||
    rows.submitCost ||
    rows.sessionTokens ||
    rows.sessionCost ||
    rows.sessionIncomplete
  );
}

/** A cost cell of the popover grid: the amount and what to say about its origin on hover. */
export interface UsageCostCell {
  value: string;
  hint: string;
}

/** One row of the composer popover's Usage grid; tokens stay numbers, the view formats them. */
export interface UsageGridRow {
  scope: "run" | "chat";
  tokens:
    | { kind: "total"; total: number }
    | { kind: "split"; prompt: number; completion: number }
    | { kind: "incomplete"; reason: string }
    | null;
  cost: UsageCostCell | null;
}

function costCell(cost: UsageCostDisplay | null): UsageCostCell | null {
  return cost ? { value: cost.value, hint: cost.hint ?? cost.label } : null;
}

/**
 * The popover's "This run" and "This chat" rows. The runtime decides whether a cost exists and whether it is
 * an estimate; an incomplete chat shows its reason in place of tokens and no cost.
 */
export function usageGridRows(taskBudget: unknown, usageLedger: unknown): UsageGridRow[] {
  const rows = usageHonestyRows(taskBudget, usageLedger);
  const budget = isRecord(taskBudget) ? taskBudget : null;
  const ledger = isRecord(usageLedger) ? usageLedger : null;
  const session = ledger && isRecord(ledger.session) ? ledger.session : null;
  const result: UsageGridRow[] = [];

  const total = budget?.totalTokens;
  const runTokens =
    typeof total === "number" && Number.isFinite(total)
      ? ({ kind: "total", total } as const)
      : null;
  const runCost = costCell(rows.submitCost);
  if (runTokens || runCost) result.push({ scope: "run", tokens: runTokens, cost: runCost });

  const prompt = session?.promptTokens;
  const completion = session?.completionTokens;
  const chatTokens = rows.sessionIncomplete
    ? ({ kind: "incomplete", reason: rows.sessionIncomplete } as const)
    : rows.sessionTokens !== null && typeof prompt === "number" && typeof completion === "number"
      ? ({ kind: "split", prompt, completion } as const)
      : null;
  const chatCost = costCell(
    rows.sessionIncomplete ? null : usageCostDisplay(session?.costUsd, session?.costEstimated)
  );
  if (chatTokens || chatCost) result.push({ scope: "chat", tokens: chatTokens, cost: chatCost });
  return result;
}
