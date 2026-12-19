import SwiftUI
import MokunGUIKit

/// How a beat shows its thought: `window` while it streams and for the newest thought of a live turn
/// (8 lines, newest text at the bottom), `tail` for every other finished thought (its last 2 lines as
/// they wrap, see `ThoughtTail`), `full` after a click or at the detailed density, `hidden` at the
/// compact density until a click. Shown text never vanishes by itself: only the height is bounded.
enum TurnThoughtMode: Equatable {
    case window, tail, full, hidden

    static let windowLines: CGFloat = 8
    static let tailLines = 2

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
/// is selectable text with a "Show less" under it. The text is the chat UI face in the rail ink.
struct TurnBeatThought: View {
    let text: String
    let mode: TurnThoughtMode
    let streaming: Bool
    let toggle: () -> Void
    @Environment(\.chatFontSize) private var fontSize
    @State private var hovered = false
    @FocusState private var lessFocused: Bool

    private var points: CGFloat { MokunType.proseMatchedSansSize(fontSize) }

    /// The space above the thought's first line, in every mode that sets it as text.
    static let textTop: CGFloat = 2
    /// The space below its last line in the window and the tail.
    static let textBottom: CGFloat = 4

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

    /// The whole thought; its "Show less" is quiet rail ink that shows while the pointer is over the thought
    /// (or it has focus), so a group of whole thoughts does not repeat a control under every one.
    private var fullThought: some View {
        VStack(alignment: .leading, spacing: 6) {
            TurnThinkingExpandedDetailPublic(reasoning: text, isLive: streaming, ink: MokunTheme.railInk)
            Button(String(localized: "Show less"), action: toggle)
                .buttonStyle(.plain)
                .font(MokunType.chatChrome(fontSize, offset: -3, weight: .medium))
                .foregroundStyle(MokunTheme.railInk)
                .focused($lessFocused)
                .opacity(hovered || lessFocused ? 1 : 0)
                .animation(MokunMotion.quick, value: hovered)
        }
        .contentShape(Rectangle())
        .onHover { hovered = $0 }
    }

    @ViewBuilder
    private var clippedThought: some View {
        if text.isEmpty {
            if streaming {
                ActivityShimmeringText(text: String(localized: "Thinking…"), font: MokunType.chatUi(fontSize), active: true)
            }
        } else {
            Button(action: toggle) {
                Group {
                    if mode == .window { windowText } else { ThoughtTailText(text: text, hovered: hovered) }
                }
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

    /// The live window: the newest lines of a streaming thought, scrolling up as it grows.
    private var windowText: some View {
        Text(LiveThoughtViewport.plainText(LiveThoughtViewport.window(of: text) ?? text))
            .font(MokunType.chatUi(fontSize))
            .lineSpacing(points * 0.25)
            .foregroundStyle(MokunTheme.railInk)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.top, Self.textTop)
            .padding(.bottom, Self.textBottom)
            .frame(maxWidth: .infinity, alignment: .leading)
            .liveThoughtViewport(lines: TurnThoughtMode.windowLines, lineHeight: points * 1.45, capped: true)
    }
}

/// A finished thought's last lines: whole lines as they wrap at the beat's width, so the first line sits
/// level with the beat's dot and no line is cut or faded.
private struct ThoughtTailText: View {
    let text: String
    let hovered: Bool
    @Environment(\.chatFontSize) private var fontSize
    @State private var width: CGFloat = 0

    var body: some View {
        let points = MokunType.proseMatchedSansSize(fontSize)
        Text(ThoughtTail.text(text, width: width, font: NSFont.systemFont(ofSize: points), lines: TurnThoughtMode.tailLines))
            .font(MokunType.chatUi(fontSize))
            .lineSpacing(points * 0.25)
            .lineLimit(TurnThoughtMode.tailLines)
            .foregroundStyle(hovered ? MokunTheme.inkSecondary : MokunTheme.railInk)
            .padding(.top, TurnBeatThought.textTop)
            .padding(.bottom, TurnBeatThought.textBottom)
            .frame(maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: CGFloat.self, of: { $0.size.width }) { width = $0 }
    }
}

/// The end of a thought in at most `lines` lines as TextKit wraps it at `width`: markdown marks dropped and
/// paragraph breaks folded into spaces (so no shown line is empty). It starts at the earliest sentence whose
/// rest still fits, so it reads as whole sentences; only when the last sentence alone is too long does it
/// start mid-sentence, behind "…". Sentences are the system's (ICU) boundaries, in any language. Without a
/// width yet it is the whole folded text, which the view's line limit cuts.
enum ThoughtTail {
    /// Text laid out per tail: several times the two widest lines, so the cut never shows.
    private static let measuredCharacters = 1_200
    private static let ellipsis = "\u{2026}"
    private nonisolated(unsafe) static let cache: NSCache<NSString, NSString> = {
        let cache = NSCache<NSString, NSString>()
        cache.countLimit = 256
        return cache
    }()

    static func text(_ thought: String, width: CGFloat, font: NSFont, lines: Int) -> String {
        let flat = folded(thought)
        guard width > 0, lines > 0, !flat.isEmpty else { return flat }
        let key = "\(Int(width.rounded()))|\(font.pointSize)|\(lines)|\(flat)" as NSString
        if let hit = cache.object(forKey: key) { return hit as String }
        let result = measuredTail(flat, width: width, font: font, lines: lines)
        cache.setObject(result as NSString, forKey: key)
        return result
    }

    /// The thought as one paragraph of plain words.
    static func folded(_ thought: String) -> String {
        LiveThoughtViewport.plainText(thought)
            .split(whereSeparator: \.isWhitespace)
            .joined(separator: " ")
    }

    private static func measuredTail(_ flat: String, width: CGFloat, font: NSFont, lines: Int) -> String {
        var source = flat
        var cut = false
        if flat.count > measuredCharacters {
            let start = flat.index(flat.endIndex, offsetBy: -measuredCharacters)
            let afterSpace = flat[start...].firstIndex(of: " ").map { flat.index(after: $0) } ?? start
            source = String(flat[afterSpace...])
            cut = true
        }
        let starts = lineStarts(source, width: width, font: font)
        guard starts.count > lines else { return cut ? ellipsis + source : source }
        let utf16 = source.utf16
        var offset = starts[starts.count - lines]
        // A sentence that starts before the last lines needs more of them than there are: look from there on.
        for sentence in sentenceStarts(source) where sentence >= offset {
            let candidate = String(source[utf16.index(utf16.startIndex, offsetBy: sentence)...])
            if lineStarts(candidate, width: width, font: font).count <= lines { return candidate }
        }
        // "…" widens the first shown line: step a word on until the tail fits again.
        for _ in 0..<8 {
            let index = utf16.index(utf16.startIndex, offsetBy: offset)
            let candidate = ellipsis + source[index...]
            if lineStarts(candidate, width: width, font: font).count <= lines { return candidate }
            guard let space = source[index...].dropFirst().firstIndex(of: " ") else { return candidate }
            offset = utf16.distance(from: utf16.startIndex, to: source.index(after: space))
        }
        return ellipsis + source[utf16.index(utf16.startIndex, offsetBy: offset)...]
    }

    /// The UTF-16 offset each sentence starts at.
    private static func sentenceStarts(_ text: String) -> [Int] {
        var starts: [Int] = []
        let whole = text as NSString
        whole.enumerateSubstrings(
            in: NSRange(location: 0, length: whole.length), options: [.bySentences, .substringNotRequired]
        ) { _, range, _, _ in
            starts.append(range.location)
        }
        return starts
    }

    /// The UTF-16 offset each wrapped line starts at.
    private static func lineStarts(_ text: String, width: CGFloat, font: NSFont) -> [Int] {
        let storage = NSTextStorage(string: text, attributes: [.font: font])
        let layout = NSLayoutManager()
        let container = NSTextContainer(size: CGSize(width: width, height: .greatestFiniteMagnitude))
        container.lineFragmentPadding = 0
        layout.addTextContainer(container)
        storage.addLayoutManager(layout)
        layout.ensureLayout(for: container)
        var starts: [Int] = []
        var glyph = 0
        while glyph < layout.numberOfGlyphs {
            var range = NSRange()
            layout.lineFragmentRect(forGlyphAt: glyph, effectiveRange: &range)
            starts.append(layout.characterIndexForGlyph(at: range.location))
            glyph = max(NSMaxRange(range), glyph + 1)
        }
        return starts
    }
}
