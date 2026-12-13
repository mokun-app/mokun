import SwiftUI

/// "Take over the newer version" / "Which version do you want to keep?": the sheet a copied page's
/// "Newer version in …" chip opens. The words, buttons and rows come from `TakeOverSheetModel`; this draws
/// them. Esc is "Not now"; "Details per element" folds the list where one conflict can be decided the other
/// way. State lives in `TakeOverSheetStore`. Mirrors Tauri `TakeOverDialog.tsx`.
struct TakeOverSheet: View {
    let store: TakeOverSheetStore
    /// "Not now", Esc, or the answer that landed.
    let onClose: () -> Void

    @State private var detailsOpen = false

    var body: some View {
        SettingsSheetScaffold(
            systemImage: "arrow.up.right.square",
            title: store.model?.title ?? String(localized: "Take over the newer version"),
            minWidth: 460,
            minHeight: 260
        ) {
            content
        } footer: {
            footer
        }
        .interactiveDismissDisabled(store.isWorking)
        .task { await store.load() }
        .onChange(of: store.isDone) { _, done in if done { onClose() } }
    }

    @ViewBuilder
    private var content: some View {
        switch store.phase {
        case .loading:
            HStack(spacing: 8) {
                MokunSpinner()
                Text("Looking at the differences…")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
            }
            .accessibilityElement(children: .combine)
        case .failed(let message):
            failure(message)
        case .ready:
            if let model = store.model { ready(model) }
        }
    }

    private func ready(_ model: TakeOverSheetModel) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(model.summary, id: \.self) { line in
                Text(line)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !model.rows.isEmpty {
                InspectorDisclosure(title: String(localized: "Details per element"), isExpanded: $detailsOpen) {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(model.rows) { row in detail(row) }
                        if model.isTruncated {
                            Text("More elements differ than are listed here.")
                                .font(MokunType.chrome(MokunType.bodySmall))
                                .foregroundStyle(MokunTheme.inkMuted)
                        }
                    }
                }
            }
            Text(model.note)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            if let error = store.error { failure(error) }
        }
    }

    private func detail(_ row: TakeOverSheetModel.Row) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(verbatim: "\(row.label) · \(row.action)")
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
            if row.isConflict {
                MokunSegmentedControl(
                    segments: [
                        .init(value: TakeOverPick.theirs, title: "Newer version", help: "Keep the newer version of this element"),
                        .init(value: TakeOverPick.ours, title: "Yours", help: "Keep your version of this element"),
                    ],
                    selection: row.pick,
                    accessibilityLabel: "Keep: \(row.label)"
                ) { store.pick(row.id, $0) }
            } else {
                Group {
                    if row.side == .ours { Text("Yours") } else { Text("Newer version") }
                }
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .accessibilityElement(children: .contain)
    }

    private func failure(_ message: String) -> some View {
        Text(message)
            .font(MokunType.chrome(MokunType.bodySmall))
            .foregroundStyle(MokunTheme.danger)
            .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder
    private var footer: some View {
        Spacer()
        if store.isWorking { MokunSpinner() }
        if let model = store.model {
            ForEach(model.buttons, id: \.id) { button in
                answerButton(button)
            }
        } else {
            Button("Not now", action: onClose)
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
        }
    }

    @ViewBuilder
    private func answerButton(_ button: TakeOverSheetModel.Button) -> some View {
        let action: () -> Void = { Task { await store.answer(button.id) } }
        if button.isPrimary {
            Button(button.label, action: action)
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
                .disabled(store.isWorking)
        } else {
            Button(button.label, action: action)
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(button.id == .notNow ? .cancelAction : nil)
                .disabled(store.isWorking)
        }
    }
}
