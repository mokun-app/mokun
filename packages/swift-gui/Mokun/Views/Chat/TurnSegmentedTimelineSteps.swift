import SwiftUI
import MokunGUIKit

/// Quiet hover feedback for a rail row that opens. Plain rows never use it.
private struct TurnRowHover: ViewModifier {
    @State private var isHovered = false

    func body(content: Content) -> some View {
        content
            .onHover { isHovered = $0 }
            .background {
                RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                    .fill(isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : .clear)
                    .padding(.horizontal, -6)
                    .padding(.vertical, -2)
            }
            .animation(MokunMotion.quick, value: isHovered)
    }
}

extension View {
    func turnRowHover() -> some View { modifier(TurnRowHover()) }
}

struct TurnLiveStatusBare: View {
    let status: ChatGenerationStatusKind
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var phrase: String {
        switch status {
        case .activeTool(_, let label):
            return label
        case .compacting:
            return String(localized: "Compacting context…")
        case .waitingProvider:
            return String(localized: "Waiting for provider…")
        case .awaitingPermission:
            return String(localized: "Waiting for your approval…")
        case .awaitingInput:
            return String(localized: "Waiting for your input…")
        case .whimsicalIdle, .composing:
            return generationIdlePhrase(at: Date(), mode: mode, submitTopic: submitTopic)
        default:
            return String(localized: "Working…")
        }
    }

    private var usesIdlePhrase: Bool {
        switch status {
        case .whimsicalIdle, .composing: return true
        default: return false
        }
    }

    var body: some View {
        Group {
            if usesIdlePhrase {
                TimelineView(.periodic(from: .now, by: generationIdlePhraseCycleDuration)) { context in
                    ActivityShimmeringText(
                        text: generationIdlePhrase(
                            at: context.date,
                            mode: mode,
                            submitTopic: submitTopic
                        ),
                        font: MokunType.chatUi(fontSize),
                        active: !reduceMotion
                    )
                }
            } else {
                ActivityShimmeringText(
                    text: phrase,
                    font: MokunType.chatUi(fontSize),
                    active: !reduceMotion
                )
            }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentTransition(.opacity)
    }
}

struct TurnThinkingExpandedDetailPublic: View {
    let reasoning: String
    /// Live windows change every patch: skip the parse caches for them.
    var isLive = false
    var ink: Color = MokunTheme.railInk
    @Environment(\.chatFontSize) private var fontSize
    @State private var showsFullThought = false

    /// Finished thoughts past this render their newest part first; a 100k-char
    /// selectable `Text` otherwise lays out in full on every mount.
    private static let collapsedFinishedCharacters = 12_000

    private var truncatedStart: String.Index? {
        guard !isLive, !showsFullThought,
              reasoning.utf8.count > Self.collapsedFinishedCharacters,
              let start = reasoning.index(
                reasoning.endIndex,
                offsetBy: -Self.collapsedFinishedCharacters,
                limitedBy: reasoning.startIndex
              ) else { return nil }
        return snappedWindowStart(in: reasoning, from: start)
    }

    var body: some View {
        let start = truncatedStart
        VStack(alignment: .leading, spacing: 6) {
            if start != nil {
                Button("Show full thought") { showsFullThought = true }
                    .buttonStyle(.plain)
                    .font(MokunType.chatChrome(fontSize, offset: -3, weight: .medium))
                    .foregroundStyle(MokunTheme.accent)
            }
            thoughtText(start.map { String(reasoning[$0...]) } ?? reasoning)
        }
    }

    @ViewBuilder
    private func thoughtText(_ text: String) -> some View {
        if isLive {
            Text(LiveThoughtViewport.plainText(text))
                .font(MokunType.chatCaption(fontSize))
                .foregroundStyle(ink)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 2)
                .padding(.bottom, 4)
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            markdownThought(text)
        }
    }

    private func markdownThought(_ text: String) -> some View {
        MarkdownText(text, stripXml: false, cachesParse: true)
            .font(MokunType.chatUi(fontSize))
            .foregroundStyle(ink)
            .environment(\.markdownProseForeground, ink)
            .environment(\.markdownProseItalic, false)
            .markdownPreferUiFont(true)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.top, 2)
            .padding(.bottom, 4)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}
