import SwiftUI

/// The browser pane's before / after: the page as it was before the agent's first change next to
/// the page now, and what differs. The state lives in `BrowserBeforeAfterModel`.
struct BrowserBeforeAfterSheet: View {
    let model: BrowserBeforeAfterModel
    let onClose: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Before / after")
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Spacer()
                Button("Done", action: onClose)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
            ScrollView { content.frame(maxWidth: .infinity, alignment: .leading) }
        }
        .padding(16)
        .frame(minWidth: 520, idealWidth: 640, minHeight: 360, idealHeight: 520)
    }

    @ViewBuilder
    private var content: some View {
        switch model.status {
        case .idle, .running:
            HStack(spacing: 8) {
                MokunSpinner()
                Text("Comparing…").foregroundStyle(MokunTheme.inkSecondary)
            }
        case .failed(let message):
            Text(message)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
        case .done(let compared, _, _):
            CanvasCompareResultView(compared: compared, sides: .beforeNow)
        }
    }
}

enum BrowserBeforeAfterFormat {
    /// "14:02" — when the earlier picture was taken, in the viewer's clock.
    static func time(_ epochMs: Double) -> String {
        Date(timeIntervalSince1970: epochMs / 1000).formatted(date: .omitted, time: .shortened)
    }
}
