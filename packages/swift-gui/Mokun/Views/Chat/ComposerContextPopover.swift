// Chat/ComposerContextPopover.swift
// What the composer's context ring opens, in Chat, Code and Design alike: the
// context window, and the provider's token and cost report when the runtime
// has one. Nothing else about the session lives here.

import MokunGUIKit
import SwiftUI

struct ComposerContextPopover: View {
    let status: ComposerStatus

    @Environment(MokunAPIService.self) private var apiService

    private var state: AgentState? { apiService.currentState }

    private var hasUsage: Bool { state?.taskBudget != nil || (state?.usageLedger?.session.eventCount ?? 0) > 0 }

    var body: some View {
        MokunPanelStack {
            MokunPanelSection {
                MokunSectionHeader(title: String(localized: "Context"))
                InspectorMeterRow(
                    label: String(localized: "Window"),
                    value: status.maxContextTokens > 0
                        ? "\(Self.compactNumber(status.contextTokens)) / \(Self.compactNumber(status.maxContextTokens))"
                        : String(localized: "Idle"),
                    ratio: status.maxContextTokens > 0 ? Double(status.contextTokens) / Double(status.maxContextTokens) : 0,
                    isCritical: ContextUsagePresentation.Level(wire: status.contextUsageLevel) == .critical,
                    assumedNote: status.maxContextTokens > 0 && ContextUsagePresentation.isWindowAssumed(status.contextWindowSource)
                        ? ContextUsagePresentation.assumedWindowNote
                        : nil
                )
            }
            if hasUsage {
                MokunPanelSection {
                    MokunSectionHeader(title: String(localized: "Usage"))
                    usageRows
                }
            }
        }
        .padding(14)
        .frame(width: Self.width)
    }

    static let width: CGFloat = 280

    @ViewBuilder
    private var usageRows: some View {
        if let budget = state?.taskBudget {
            InspectorStatRow(
                label: String(localized: "This submit (provider-reported tokens)"),
                value: "\(Self.compactNumber(budget.totalTokens))"
            )
        }
        if let submit = state?.usageLedger?.thisSubmit,
           let cost = UsageHonestyFormat.costDisplay(submit.costUsd, estimated: submit.costEstimated) {
            InspectorStatRow(label: cost.label, value: cost.value)
                .help(cost.help ?? "")
        }
        if let ledger = state?.usageLedger {
            if ledger.session.incomplete {
                InspectorStatRow(
                    label: String(localized: "This session"),
                    value: ledger.session.incompleteReason ?? String(localized: "Incomplete — some turns have no provider usage")
                )
            } else if let tokens = UsageHonestyFormat.tokenPair(
                prompt: ledger.session.promptTokens,
                completion: ledger.session.completionTokens
            ) {
                InspectorStatRow(label: String(localized: "This session"), value: tokens)
            }
            if !ledger.session.incomplete,
               let cost = UsageHonestyFormat.costDisplay(
                   ledger.session.costUsd,
                   estimated: ledger.session.costEstimated,
                   session: true
               ) {
                InspectorStatRow(label: cost.label, value: cost.value)
                    .help(cost.help ?? "")
            }
        }
    }

    /// The app's display language without the system region: an English UI on a German-region Mac still reads "8.19K".
    nonisolated static func displayLocale() -> Locale { Locale(identifier: UiLocaleHeader.value()) }

    /// Compact count in the app's language; ICU rounds into the next unit, so
    /// thousands never print as "1000K".
    nonisolated static func compactNumber(_ n: Int, locale: Locale = displayLocale()) -> String {
        guard n >= 1_000 else { return n.formatted(.number.locale(locale)) }
        return n.formatted(.number.notation(.compactName).precision(.significantDigits(1...3)).locale(locale))
    }
}
