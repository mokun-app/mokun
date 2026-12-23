// Views/LocalModels/LocalModelReasons.swift
// "Why this one?": what the suggested model takes of this Mac's memory and what speaks for it.

import SwiftUI

struct LocalModelReasons: View {
    let suggestion: LocalSuggestion
    let isSmaller: Bool
    let computer: LocalLibrary.Computer?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(isSmaller ? String(localized: "The best of the smaller ones") : String(localized: "The best fit for this Mac"))
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            if let computer {
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(LocalModelText.memoryHeading).fontWeight(.semibold).foregroundStyle(MokunTheme.ink)
                        Spacer(minLength: 8)
                        Text(LocalModelMemoryBar.share(suggestion.memory, totalMiB: computer.totalMiB)).foregroundStyle(MokunTheme.inkMuted)
                    }
                    .font(MokunType.chrome(MokunType.bodySmall))
                    LocalModelMemoryBar(memory: suggestion.memory, totalMiB: computer.totalMiB)
                    Text(LocalModelReason.memory(suggestion.memory, contextTokens: suggestion.contextTokens))
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Grid(alignment: .topLeading, horizontalSpacing: 12, verticalSpacing: 10) {
                ForEach(LocalModelReason.rows(suggestion)) { row in
                    GridRow {
                        Text(row.title).fontWeight(.semibold).foregroundStyle(MokunTheme.ink)
                        Text(row.text)
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .font(MokunType.chrome(MokunType.bodySmall))
                }
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 20)
        .frame(width: 420, alignment: .leading)
    }
}

/// The computer's memory with the model's and the conversation's part of it.
struct LocalModelMemoryBar: View {
    let memory: LocalMemoryUse
    let totalMiB: Double

    /// "38 GB of 64 GB"
    static func share(_ memory: LocalMemoryUse, totalMiB: Double) -> String {
        let used = LocalModelText.memory(memory.modelMiB + memory.conversationMiB)
        return String(localized: "\(used) of \(LocalModelText.memory(totalMiB))", comment: "Memory used of memory there is, e.g. 38 GB of 64 GB")
    }

    /// "Takes 38 GB of 64 GB memory"
    static func words(_ memory: LocalMemoryUse, totalMiB: Double) -> String {
        String(localized: "Takes \(share(memory, totalMiB: totalMiB)) memory", comment: "Local model; the argument reads 38 GB of 64 GB")
    }

    var body: some View {
        GeometryReader { geometry in
            let width = { (part: Double) in totalMiB > 0 ? geometry.size.width * min(1, part / totalMiB) : 0 }
            HStack(spacing: 1) {
                Rectangle().fill(MokunTheme.inkMuted).frame(width: width(memory.modelMiB))
                Rectangle().fill(MokunTheme.accentFill).frame(width: width(memory.conversationMiB))
                Spacer(minLength: 0)
            }
        }
        .frame(height: 10)
        .background(MokunTheme.panelMuted)
        .clipShape(Capsule())
        .accessibilityHidden(true)
    }
}
