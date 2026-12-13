import MokunGUIKit
import SwiftUI

/// The answer as flowing paragraphs. The stretch being spoken stands in ink and semibold inside its
/// paragraph, what was said before it is dimmed, what is still to come is muted; the stretch always
/// starts and ends on a word. The view follows the voice; scrolling by hand pauses that until the next
/// stretch or the jump button.
struct TalkLyricsView: View {
    let paragraphs: [TalkCaptions.Paragraph]
    let span: Range<Int>?
    let settled: Bool

    @State private var following = true
    @Environment(\.dynamicTypeSize) private var typeSize

    /// How much of the view's top and bottom edge fades out (share of its height).
    /// @provenance design
    private static let fade: CGFloat = 0.12

    private var currentParagraph: Int? {
        span.flatMap { TalkCaptions.paragraph(containing: $0.lowerBound, in: paragraphs) }
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.vertical) {
                VStack(spacing: CompanionSpace.s20) {
                    ForEach(paragraphs) { paragraph in
                        Text(styled(paragraph))
                            .lineSpacing(CompanionType.heading * 0.3)
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: .infinity)
                            .id(paragraph.id)
                            .transition(.opacity)
                    }
                }
                .padding(.vertical, CompanionSpace.s32)
                .animation(CompanionMotion.standard, value: span)
            }
            .scrollIndicators(.hidden)
            .onScrollPhaseChange { _, phase in
                if phase == .interacting { following = false }
            }
            .mask(fadeMask)
            .overlay(alignment: .bottomTrailing) {
                if !following, span != nil {
                    Button {
                        Haptics.tap()
                        following = true
                        follow(proxy)
                    } label: {
                        Image(systemName: "arrow.down.to.line")
                            .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .medium))
                            .foregroundStyle(CompanionTheme.ink)
                            .frame(width: CompanionSpace.s40, height: CompanionSpace.s40)
                            .background(Circle().fill(CompanionTheme.panelMuted))
                    }
                    .hitTarget()
                    .accessibilityLabel("Jump to current sentence")
                    .transition(.opacity)
                }
            }
            .animation(CompanionMotion.standard, value: following)
            .onChange(of: currentParagraph) { _, _ in
                following = true
                follow(proxy)
            }
            .onChange(of: paragraphs.count) { _, _ in follow(proxy) }
            .onAppear { follow(proxy) }
        }
    }

    private func follow(_ proxy: ScrollViewProxy) {
        guard following, let currentParagraph else { return }
        withAnimation(CompanionMotion.standard) { proxy.scrollTo(currentParagraph, anchor: .center) }
    }

    /// The paragraph with its heard, current and upcoming stretches in their own ink.
    private func styled(_ paragraph: TalkCaptions.Paragraph) -> AttributedString {
        let bounds = settled ? paragraph.range : (span ?? paragraph.range.upperBound..<paragraph.range.upperBound)
        let parts = TalkCaptions.split(paragraph, from: bounds.lowerBound, to: bounds.upperBound)
        let heard = settled ? CompanionTheme.ink : CompanionTheme.ink.opacity(CompanionOpacity.faint)
        return run(parts.before, heard, .regular) + run(parts.within, CompanionTheme.ink, settled ? .regular : .semibold)
            + run(parts.after, CompanionTheme.inkMuted, .regular)
    }

    private func run(_ text: String, _ color: Color, _ weight: Font.Weight) -> AttributedString {
        var piece = AttributedString(text)
        piece.foregroundColor = color
        piece.font = CompanionTheme.chrome(CompanionType.heading, weight: weight).font(at: typeSize)
        return piece
    }

    private var fadeMask: some View {
        LinearGradient(
            stops: [
                .init(color: .clear, location: 0),
                .init(color: .black, location: Self.fade),
                .init(color: .black, location: 1 - Self.fade),
                .init(color: .clear, location: 1)
            ],
            startPoint: .top, endPoint: .bottom)
    }
}
