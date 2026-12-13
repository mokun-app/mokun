import MokunGUIKit
import SwiftUI

/// Opens the chat's browser pane sheet on a target; set by the chat that hosts the sheet.
private struct ShowInBrowserPaneKey: EnvironmentKey {
    static let defaultValue: (@MainActor (BrowserPaneTarget?) -> Void)? = nil
}

extension EnvironmentValues {
    var showInBrowserPane: (@MainActor (BrowserPaneTarget?) -> Void)? {
        get { self[ShowInBrowserPaneKey.self] }
        set { self[ShowInBrowserPaneKey.self] = newValue }
    }
}

/// The step cards of a rail row: one per stretch of browser calls (the runtime folds, this draws).
struct BrowserStepCardRows: View {
    let steps: [TurnStepSnapshot]

    var body: some View {
        ForEach(steps.filter { $0.browser?.card != nil }) { step in
            if let card = step.browser?.card { BrowserStepCardRow(card: card) }
        }
    }
}

struct BrowserStepCardRow: View {
    let card: BrowserStepCard
    @Environment(\.showInBrowserPane) private var showInPane

    private var isRunning: Bool { card.phase == .running || card.phase == .pending }

    var body: some View {
        TurnAlignedRow {
            glyph
        } content: {
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(card.title)
                    .companionFont(MokunType.railTitle)
                    .fontWeight(.semibold)
                    .foregroundStyle(card.phase == .failed ? MokunTheme.danger : MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
                if !card.steps.isEmpty { stepLabels }
                if let showInPane, let target = card.show {
                    Button {
                        Haptics.tap()
                        showInPane(target)
                    } label: {
                        Text("Show in the browser pane")
                            .companionFont(MokunType.railTitle)
                            .foregroundStyle(CompanionTheme.accent)
                            .frame(minHeight: 44, alignment: .leading)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    @ViewBuilder
    private var glyph: some View {
        if isRunning {
            TurnRunningDot()
        } else {
            Image(systemName: card.phase == .failed ? "xmark" : "safari")
                .companionFont(MokunType.railGlyph)
                .foregroundStyle(card.phase == .failed ? MokunTheme.danger : MokunTheme.inkMuted)
                .railGlyphFrame()
        }
    }

    /// The labels joined " · ", the newest one bold.
    private var stepLabels: some View {
        let labels = card.steps.map(\.label)
        let earlier = labels.dropLast().map { $0 + " · " }.joined()
        return (Text(earlier).foregroundStyle(MokunTheme.inkMuted)
            + Text(labels.last ?? "").fontWeight(.semibold).foregroundStyle(MokunTheme.inkSecondary))
            .companionFont(MokunType.railTitle)
            .lineLimit(2)
            .truncationMode(.head)
    }
}
