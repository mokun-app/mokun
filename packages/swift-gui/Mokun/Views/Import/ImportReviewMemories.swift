// Views/Import/ImportReviewMemories.swift
// The memory list of the review: a checkbox, the text (a click edits it), a meta line and a flag.

import SwiftUI

struct ImportReviewMemories: View {
    @Bindable var model: ImportFlowModel

    @State private var editingId: String?
    @FocusState private var editFocused: Bool

    var body: some View {
        ImportCard(spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text("Memories")
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                Text("\(model.keptCount) of \(model.draft.rows.count) kept", comment: "Import review: ticked memories of all found")
                    .font(MokunType.chrome(MokunType.caption))
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            if model.draft.rows.isEmpty {
                Text("No memories came with it.")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
            } else {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach($model.draft.rows) { $row in
                        if row.id != model.draft.rows.first?.id { MokunDivider() }
                        memoryRow($row).padding(.vertical, 10)
                    }
                }
            }
        }
    }

    private func memoryRow(_ row: Binding<ImportMemoryRow>) -> some View {
        let value = row.wrappedValue
        return HStack(alignment: .top, spacing: 10) {
            // The checkbox style draws its label, so the text beside it names the box for VoiceOver only.
            Toggle(isOn: row.keep) { EmptyView() }
                .toggleStyle(.mokunCheckbox)
                .accessibilityLabel(Text(verbatim: value.text))
                .disabled(value.isLocked)
                .padding(.top, 2)
            VStack(alignment: .leading, spacing: 4) {
                memoryText(row)
                if let meta = ImportReviewDraft.meta(for: value.candidate) {
                    Text(meta)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                flag(value)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private func memoryText(_ row: Binding<ImportMemoryRow>) -> some View {
        let value = row.wrappedValue
        if editingId == value.id {
            TextField(String(localized: "Memory", comment: "Import review: the text field of one memory"), text: row.text, axis: .vertical)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .focused($editFocused)
                .mokunFocusOnAppear { editFocused = true }
                .onSubmit { editingId = nil }
        } else {
            Button { if !value.isLocked { editingId = value.id } } label: {
                Text(value.text)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(value.keep ? MokunTheme.ink : MokunTheme.inkMuted)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .focusEffectDisabled()
            .accessibilityHint(value.isLocked ? "" : String(localized: "Edits this memory", comment: "VoiceOver hint of a memory row in the import review"))
        }
    }

    @ViewBuilder
    private func flag(_ row: ImportMemoryRow) -> some View {
        if row.candidate.flags.secret {
            flagLine(String(localized: "Looks like a secret. Mokun never keeps keys in memory."), tint: MokunTheme.danger, symbol: "key")
        } else if row.candidate.flags.past {
            flagLine(String(localized: "This date has passed: kept as a past event"), tint: MokunTheme.warning, symbol: "clock")
        }
        if row.isSuperseded {
            flagLine(String(localized: "A newer line replaces this one"), tint: MokunTheme.warning, symbol: "arrow.triangle.2.circlepath")
        }
    }

    private func flagLine(_ text: String, tint: Color, symbol: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            MokunSymbolImage(name: symbol, pointSize: MokunIconSize.caption, weight: .medium)
            Text(text).fixedSize(horizontal: false, vertical: true)
        }
        .font(MokunType.chrome(MokunType.caption, weight: .medium))
        .foregroundStyle(tint)
        .accessibilityElement(children: .combine)
    }
}
