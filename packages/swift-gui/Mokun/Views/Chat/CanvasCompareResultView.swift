import AppKit
import SwiftUI

/// What a comparison found: the two pictures side by side and the differences in plain words.
/// "Compare with the running app" (mockup / app) and the browser pane's before / after share it.
struct CanvasCompareResultView: View {
    enum Sides {
        case mockupApp, beforeNow

        var left: String {
            switch self {
            case .mockupApp: String(localized: "Mockup")
            case .beforeNow: String(localized: "Before")
            }
        }

        var right: String {
            switch self {
            case .mockupApp: String(localized: "Running app")
            case .beforeNow: String(localized: "Now")
            }
        }

        func line(_ difference: CompareDifference) -> String {
            switch self {
            case .mockupApp: difference.line
            case .beforeNow: difference.beforeAfterLine
            }
        }
    }

    let compared: CanvasCompareOutcome.Compared
    let sides: Sides

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 12) {
                    picture(sides.left, compared.mockupPng)
                    picture(sides.right, compared.appPng)
                }
                VStack(alignment: .leading, spacing: 12) {
                    picture(sides.left, compared.mockupPng)
                    picture(sides.right, compared.appPng)
                }
            }
            Text("Differences")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
            if compared.differences.isEmpty {
                Text("No differences found.").foregroundStyle(MokunTheme.inkSecondary)
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(compared.differences.enumerated()), id: \.offset) { _, difference in
                        Text(verbatim: "• " + sides.line(difference))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            if compared.omitted > 0 {
                Text("More differences not shown: \(compared.omitted)")
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
        }
    }

    @ViewBuilder
    private func picture(_ caption: String, _ png: Data) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(caption).foregroundStyle(MokunTheme.inkSecondary)
            if let image = NSImage(data: png) {
                let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                Image(nsImage: image)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .clipShape(shape)
                    .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
                    .accessibilityLabel(caption)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
