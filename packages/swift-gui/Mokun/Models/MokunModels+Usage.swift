// Models/MokunModels+Usage.swift
// Tool lifecycle, task budget, usage ledger and harness counter models, split out of MokunModels+AgentState.swift.

import MokunGUIKit
import Foundation
import os

/// Append-only tool lifecycle projection.
struct ToolCallRecord: Codable, Identifiable, Hashable {
    let id: String
    let toolName: String
    let arguments: String
    let status: String // created | running | finished
    let createdAt: Double
    let startedAt: Double?
    let finishedAt: Double?
    let result: String?
    let error: String?
    /// Set by the runtime when the call spawned the bundled Chromium.
    var launchedBrowser: Bool? = nil

    var isRunning: Bool { status == "running" || status == "created" }
}

/// Submit-scoped usage meter from `stream_telemetry`. Undefined until the first
/// observation of a submit — a missing value means "not measured yet", not "zero".
/// Threshold fields (`warnAt`/`haltAt`/…) are wire-compat ghosts: modern runtimes
/// send 0 (unlimited). Stuck work is owned by loop detection, not this meter.
struct TaskBudget: Codable, Hashable {
    let promptTokens: Int
    let completionTokens: Int
    let turns: Int
    /// Legacy: soft leash fired. Always false on meter-only runtimes.
    let warned: Bool
    /// Legacy: hard leash fired. Always false on meter-only runtimes.
    let halted: Bool
    let warnAt: Int
    let haltAt: Int
    /// Prompt + completion as counted by the runtime. Optional: older sessions
    /// and runtimes predate the field.
    let processedTokens: Int?
    /// Summed per-turn work time for the submit, in milliseconds.
    let activeMs: Int?
    let activeWarnMs: Int?
    let activeHaltMs: Int?

    /// Explicit so the time fields stay optional at call sites; `Codable`
    /// synthesis of `init(from:)` is unaffected by an extra initializer.
    init(
        promptTokens: Int,
        completionTokens: Int,
        turns: Int,
        warned: Bool,
        halted: Bool,
        warnAt: Int,
        haltAt: Int,
        processedTokens: Int? = nil,
        activeMs: Int? = nil,
        activeWarnMs: Int? = nil,
        activeHaltMs: Int? = nil
    ) {
        self.promptTokens = promptTokens
        self.completionTokens = completionTokens
        self.turns = turns
        self.warned = warned
        self.halted = halted
        self.warnAt = warnAt
        self.haltAt = haltAt
        self.processedTokens = processedTokens
        self.activeMs = activeMs
        self.activeWarnMs = activeWarnMs
        self.activeHaltMs = activeHaltMs
    }

    var totalTokens: Int { processedTokens ?? (promptTokens + completionTokens) }
    var tokenFractionUsed: Double? {
        guard haltAt > 0 else { return nil }
        return min(1, Double(totalTokens) / Double(haltAt))
    }

    /// 0–1 against the active-time halt threshold; nil when time is not tracked.
    var timeFractionUsed: Double? {
        guard let activeMs, let activeHaltMs, activeHaltMs > 0 else { return nil }
        return min(1, Double(activeMs) / Double(activeHaltMs))
    }

    /// The budget is whichever dimension is closest to stopping the run. Showing
    /// only the token fraction reported ~0 % on a submit halted for time.
    var fractionUsed: Double? {
        switch (tokenFractionUsed, timeFractionUsed) {
        case let (tokens?, time?): return max(tokens, time)
        case let (tokens?, nil): return tokens
        case let (nil, time?): return time
        case (nil, nil): return nil
        }
    }

    /// Which dimension is driving the budget — names the reason a halt fired.
    var dominantDimension: String? {
        guard let tokens = tokenFractionUsed, let time = timeFractionUsed else {
            return tokenFractionUsed != nil ? "tokens" : (timeFractionUsed != nil ? "time" : nil)
        }
        return time > tokens ? "time" : "tokens"
    }
}

/// Host-reported usage for one scope. Absent keys were not sent — never guessed.
struct UsageScopeTotals: Codable, Hashable {
    var promptTokens: Int? = nil
    var completionTokens: Int? = nil
    var cachedTokens: Int? = nil
    /// Finite host `usage.cost`, or a list-price estimate when `costEstimated`.
    /// Missing means do not show currency.
    var costUsd: Double? = nil
    /// True when `costUsd` is a models.dev list-price estimate, not provider-reported.
    var costEstimated: Bool? = nil
}

struct UsageLedgerSessionTotals: Codable, Hashable {
    var promptTokens: Int? = nil
    var completionTokens: Int? = nil
    var cachedTokens: Int? = nil
    var costUsd: Double? = nil
    var costEstimated: Bool? = nil
    var incomplete: Bool
    var incompleteReason: String? = nil
    var eventCount: Int
}

/// Session usage ledger on `AgentState`. Tokens when reported; USD only if honest.
struct UsageLedgerView: Codable, Hashable {
    var thisSubmit: UsageScopeTotals
    var session: UsageLedgerSessionTotals
}

/// One cost row of the honesty matrix: a provider-reported cost, or a runtime
/// list-price estimate (`costEstimated`) shown as "≈ $…" with a help line.
struct UsageCostDisplay: Equatable {
    let label: String
    let value: String
    /// Tooltip for an estimate; nil for a provider-reported cost.
    let help: String?
}

/// Display helpers for the honesty matrix — currency only for a finite runtime cost.
enum UsageHonestyFormat {
    static let estimatedCostHelp = String(localized: "Estimated from list prices — not reported by the provider")

    /// Cost row for one scope. The runtime decides whether a cost exists and
    /// whether it is an estimate; the client never computes prices.
    static func costDisplay(
        _ cost: Double?,
        estimated: Bool?,
        session: Bool = false,
        locale: Locale = UiFormattingLocale.current()
    ) -> UsageCostDisplay? {
        guard let usd = providerReportedUsd(cost, locale: locale) else { return nil }
        if estimated == true {
            let label = session ? String(localized: "Estimated (session)") : String(localized: "Estimated")
            return UsageCostDisplay(label: label, value: "≈ " + usd, help: estimatedCostHelp)
        }
        let label = session ? String(localized: "Provider-reported (session)") : String(localized: "Provider-reported")
        return UsageCostDisplay(label: label, value: usd, help: nil)
    }

    static func providerReportedUsd(_ cost: Double?, locale: Locale = UiFormattingLocale.current()) -> String? {
        guard let cost, cost.isFinite, cost >= 0 else { return nil }
        return usdFormatters.withLock { cache in
            let formatter = cache[locale.identifier] ?? makeUsdFormatter(locale: locale)
            cache[locale.identifier] = formatter
            return formatter.string(from: NSNumber(value: cost))
        }
    }

    /// One formatter per UI locale: building one per call is costly while a transcript renders,
    /// and `NumberFormatter` is not thread-safe, so every use stays under the lock.
    private static let usdFormatters = OSAllocatedUnfairLock(initialState: [String: NumberFormatter]())

    private static func makeUsdFormatter(locale: Locale) -> NumberFormatter {
        let formatter = NumberFormatter()
        formatter.numberStyle = .currency
        formatter.currencyCode = "USD"
        formatter.locale = locale
        formatter.minimumFractionDigits = 2
        formatter.maximumFractionDigits = 4
        return formatter
    }

    static func tokenPair(prompt: Int?, completion: Int?) -> String? {
        guard let prompt, let completion else { return nil }
        return String(localized: "\(prompt + completion) (\(prompt) prompt + \(completion) completion)")
    }
}

/// The composer popover's Usage grid: label, tokens and cost per line. The runtime decides whether a cost
/// exists and whether it is an estimate; this only lays the reported numbers out.
struct UsageRowsPresentation: Equatable {
    struct Cell: Equatable {
        let text: String
        var help: String? = nil
        var muted = false
    }

    struct Row: Equatable, Identifiable {
        let label: String
        let tokens: Cell?
        let cost: Cell?
        var id: String { label }
    }

    let rows: [Row]

    init(cacheHitRatio: Double?, taskBudget: TaskBudget?, ledger: UsageLedgerView?, locale: Locale = ComposerContextPopover.displayLocale()) {
        var rows: [Row] = []
        if let cache = cacheHitRatio {
            let percent = min(max(cache, 0), 1).formatted(.percent.precision(.fractionLength(0)).locale(locale))
            rows.append(Row(label: String(localized: "From cache"), tokens: Cell(text: percent), cost: nil))
        }
        let submitCost = ledger.flatMap { Self.costCell($0.thisSubmit.costUsd, $0.thisSubmit.costEstimated, locale: locale) }
        if taskBudget != nil || submitCost != nil {
            let tokens = taskBudget.map { Cell(text: Self.tokens($0.totalTokens, locale: locale)) }
            rows.append(Row(label: String(localized: "This run"), tokens: tokens, cost: submitCost))
        }
        if let session = ledger?.session {
            let tokens: Cell?
            if session.incomplete {
                tokens = Cell(
                    text: String(localized: "Incomplete"),
                    help: session.incompleteReason ?? String(localized: "Incomplete — some turns have no provider usage"),
                    muted: true
                )
            } else if let prompt = session.promptTokens, let completion = session.completionTokens {
                let input = prompt.formatted(.number.locale(locale))
                let output = completion.formatted(.number.locale(locale))
                tokens = Cell(
                    text: Self.tokens(prompt + completion, locale: locale),
                    help: String(localized: "\(input) input · \(output) output")
                )
            } else {
                tokens = nil
            }
            let cost = session.incomplete ? nil : Self.costCell(session.costUsd, session.costEstimated, locale: locale)
            if tokens != nil || cost != nil {
                rows.append(Row(label: String(localized: "This chat"), tokens: tokens, cost: cost))
            }
        }
        self.rows = rows
    }

    private static func tokens(_ count: Int, locale: Locale) -> String {
        let compact = ComposerContextPopover.compactNumber(count, locale: locale)
        return String(localized: "\(compact) tokens")
    }

    /// Cost cell: the amount, with the estimate sentence or "Provider-reported" as its tooltip.
    private static func costCell(_ cost: Double?, _ estimated: Bool?, locale: Locale) -> Cell? {
        UsageHonestyFormat.costDisplay(cost, estimated: estimated, locale: locale).map { Cell(text: $0.value, help: $0.help ?? $0.label) }
    }
}

/// Session-scoped harness counters for the Reliability page (§8.4).
struct HarnessObservability: Codable, Hashable {
    var normalizations: Int = 0
    var fidelityWarnings: Int = 0
    var verdictsAllow: Int = 0
    var verdictsSteer: Int = 0
    var verdictsRecoverableBlock: Int = 0
    var verdictsDeny: Int = 0
    var demotions: Int = 0
    var rollbacks: Int = 0
    var recoveryEvents: Int = 0
    var evidenceRecords: Int = 0
}

