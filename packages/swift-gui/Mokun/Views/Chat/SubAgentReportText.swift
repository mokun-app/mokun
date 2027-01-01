// Chat/SubAgentReportText.swift
// A sub-agent's report as the answer it is: headings, lists and tables, not their marks. A long one
// shows its beginning, fading out, with a Show more / Show less toggle.

import SwiftUI

struct SubAgentReportText: View {
    let text: String
    @Binding var isExpanded: Bool
    @State private var fullHeight: CGFloat = 0

    private static let collapsedHeight: CGFloat = 220

    var body: some View {
        let isLong = fullHeight > Self.collapsedHeight
        VStack(alignment: .leading, spacing: 6) {
            MarkdownText(text)
                .environment(\.chatFontSize, MokunType.body)
                .environment(\.markdownProseForeground, MokunTheme.inkSecondary)
                .markdownPreferUiFont(true)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { fullHeight = $0 }
                .frame(maxHeight: isExpanded ? nil : Self.collapsedHeight, alignment: .top)
                .clipped()
                .mask(fade(isLong && !isExpanded))
            if isLong {
                Button(isExpanded ? String(localized: "Show less") : String(localized: "Show more")) {
                    withAnimation(MokunMotion.standard) { isExpanded.toggle() }
                }
                .buttonStyle(.plain)
                .font(MokunTheme.chromeFont(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.accent)
            }
        }
    }

    private func fade(_ cut: Bool) -> LinearGradient {
        LinearGradient(
            stops: [.init(color: .black, location: 0.8), .init(color: cut ? .clear : .black, location: 1)],
            startPoint: .top, endPoint: .bottom
        )
    }
}
