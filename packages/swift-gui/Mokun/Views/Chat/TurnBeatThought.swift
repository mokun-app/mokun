import SwiftUI
import MokunGUIKit

/// How a beat shows its thought: `window` while it streams and for the newest thought of a live turn
/// (8 lines, newest text at the bottom), `tail` for every other finished thought (its last 2 lines),
/// `full` after a click or at the detailed density, `hidden` at the compact density until a click.
/// Shown text never vanishes by itself: only the height is bounded.
enum TurnThoughtMode: Equatable {
    case window, tail, full, hidden

    static let windowLines: CGFloat = 8
    static let tailLines: CGFloat = 2

    /// `choice` is the user's click on this beat: true opened it whole, false sent it back to its automatic
    /// mode. A choice always wins over the density.
    static func resolve(choice: Bool?, density: ChatToolDensity, windowed: Bool) -> TurnThoughtMode {
        switch (choice, density) {
        case (true?, _): return .full
        case (_, .compact): return .hidden
        case (nil, .detailed): return .full
        default: return windowed ? .window : .tail
        }
    }

    /// A click on the thought: whole when it was not, else back to the automatic mode.
    var clickedChoice: Bool { self != .full }
}

/// The user's click on each beat's thought (true = whole, false = back to automatic), kept for the app run
/// so a lazy row that remounts keeps it. Bounded; the oldest beats are forgotten first.
@MainActor
enum TurnBeatThoughtFold {
    private static var chosen: [String: Bool] = [:]
    private static var order: [String] = []
    private static let capacity = 400

    static func choice(for beatId: String) -> Bool? { chosen[beatId] }

    static func remember(_ choice: Bool, for beatId: String) {
        if chosen.updateValue(choice, forKey: beatId) == nil {
            order.append(beatId)
            if order.count > capacity { chosen.removeValue(forKey: order.removeFirst()) }
        }
    }
}

/// One beat's thought text. Window and tail are buttons (a click opens the whole thought); the whole thought
/// is selectable text with a "Show less" under it. The text is the chat UI face in the secondary ink.
struct TurnBeatThought: View {
    let text: String
    let mode: TurnThoughtMode
    let streaming: Bool
    let toggle: () -> Void
    @Environment(\.chatFontSize) private var fontSize
    @State private var hovered = false

    private var points: CGFloat { MokunType.proseMatchedSansSize(fontSize) }

    var body: some View {
        switch mode {
        case .hidden:
            opener
        case .full:
            fullThought
        case .window, .tail:
            clippedThought
        }
    }

    /// Compact density: the thought is a quiet word until clicked.
    private var opener: some View {
        Button(action: toggle) {
            HStack(spacing: 4) {
                if streaming {
                    ActivityShimmeringText(text: String(localized: "Thinking…"), font: MokunType.chatCaption(fontSize), active: true)
                } else {
                    Text("Thought").font(MokunType.chatCaption(fontSize)).foregroundStyle(MokunTheme.railInk)
                }
                Image(systemName: "chevron.right")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                    .foregroundStyle(MokunTheme.railInk)
                    .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityValue(String(localized: "Collapsed"))
    }

    private var fullThought: some View {
        VStack(alignment: .leading, spacing: 6) {
            TurnThinkingExpandedDetailPublic(reasoning: text, isLive: streaming, ink: MokunTheme.inkSecondary)
            Button(String(localized: "Show less"), action: toggle)
                .buttonStyle(.plain)
                .font(MokunType.chatChrome(fontSize, offset: -3, weight: .medium))
                .foregroundStyle(MokunTheme.accent)
        }
    }

    @ViewBuilder
    private var clippedThought: some View {
        if text.isEmpty {
            if streaming {
                ActivityShimmeringText(text: String(localized: "Thinking…"), font: MokunType.chatUi(fontSize), active: true)
            }
        } else {
            Button(action: toggle) {
                Text(LiveThoughtViewport.plainText(LiveThoughtViewport.window(of: text) ?? text))
                    .font(MokunType.chatUi(fontSize))
                    .lineSpacing(points * 0.25)
                    .foregroundStyle(hovered && mode == .tail ? MokunTheme.ink : MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 2)
                    .padding(.bottom, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .liveThoughtViewport(
                        lines: mode == .window ? TurnThoughtMode.windowLines : TurnThoughtMode.tailLines,
                        lineHeight: points * 1.45, capped: true
                    )
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .onHover { hovered = $0 }
            .accessibilityValue(String(localized: "Collapsed"))
            // The window shrinks to the tail when the next thought starts. The transcript's scroll anchor
            // follows a layout change in one step, so the height does not ease.
            .transaction(value: mode) { transaction in
                transaction.animation = nil
                transaction.disablesAnimations = true
            }
        }
    }
}
