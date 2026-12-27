import MokunGUIKit
import SwiftUI

/// The card's picture at a fixed aspect: the pane's live frame while this card's run is the one streaming, else
/// the newest screenshot of the stretch, else a quiet placeholder (never a broken image).
struct BrowserCardPreview: View {
    let card: BrowserStepCard
    @Environment(BrowserPaneStore.self) private var store: BrowserPaneStore?
    @Environment(MokunAPIService.self) private var apiService
    @Environment(\.chatSessionFacts) private var session
    @State private var screenshot: NSImage?

    static let aspect: CGFloat = 1.6
    /// Pixels decoded: twice the card's widest side (Retina).
    private static let thumbnailPixels = 960

    private var fileURL: URL? {
        card.image.flatMap { ToolImagePreviewTarget.fileURL(forPath: $0, workspaceRoot: session.workspaceRoot) }
    }

    var body: some View {
        Color.clear
            .aspectRatio(Self.aspect, contentMode: .fit)
            .overlay(alignment: .top) { picture }
            .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
            .clipped()
            .accessibilityHidden(true)
            .task(id: fileURL) { await load() }
    }

    @ViewBuilder
    private var picture: some View {
        if card.ownBrowser == nil, card.isRunning, let store, store.hasFrame, store.frameIsLive, store.frameSessionId == apiService.displayedSessionId {
            BrowserCardLiveFrame(store: store)
        } else if let screenshot {
            Image(nsImage: screenshot)
                .resizable()
                .aspectRatio(contentMode: .fill)
        } else {
            MokunSymbolImage(name: "globe", pointSize: MokunIconSize.display, weight: .light)
                .foregroundStyle(MokunTheme.inkMuted.opacity(MokunOpacity.strong))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func load() async {
        guard let url = fileURL else { return screenshot = nil }
        if let cached = LocalImageCache.cachedThumbnail(for: url, maxPixel: Self.thumbnailPixels) {
            return screenshot = cached
        }
        let pixels = Self.thumbnailPixels
        let image = await Task.detached(priority: .userInitiated) {
            LocalImageCache.thumbnail(for: url, maxPixel: pixels)
        }.value
        guard !Task.isCancelled else { return }
        screenshot = image
    }
}

/// The only reader of the pane's `frameImage` in a card, so a new frame redraws the picture and not the card.
private struct BrowserCardLiveFrame: View {
    let store: BrowserPaneStore

    var body: some View {
        if let image = store.frameImage {
            Image(decorative: image, scale: 1)
                .resizable()
                .interpolation(.high)
                .aspectRatio(contentMode: .fill)
        }
    }
}

/// The newest steps of the stretch, the one in progress (else the last) in ink; older ones fold behind "N earlier".
struct BrowserStepList: View {
    let card: BrowserStepCard
    @Binding var expanded: Bool
    @Environment(\.chatFontSize) private var fontSize

    static let visibleCount = 3

    var body: some View {
        let live = card.steps.lastIndex { $0.phase == .running || $0.phase == .pending } ?? card.steps.count - 1
        let hidden = Self.hiddenCount(card.steps.count, expanded: expanded)
        VStack(alignment: .leading, spacing: 6) {
            if hidden > 0 || (expanded && card.steps.count > Self.visibleCount) { toggle(hidden: hidden) }
            ForEach(Array(card.steps.enumerated()).dropFirst(hidden), id: \.element.id) { index, step in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    glyph(step.phase)
                    Text(verbatim: BrowserCardPresentation.sentence(step.label))
                        .font(MokunType.chatCaption(fontSize, weight: index == live ? .medium : .regular))
                        .foregroundStyle(index == live ? MokunTheme.ink : MokunTheme.inkSecondary)
                        .lineLimit(2)
                        .truncationMode(.middle)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    static func hiddenCount(_ count: Int, expanded: Bool) -> Int {
        expanded ? 0 : max(0, count - visibleCount)
    }

    private func toggle(hidden: Int) -> some View {
        Button { withAnimation(MokunMotion.standard) { expanded.toggle() } } label: {
            HStack(spacing: 4) {
                if hidden > 0 {
                    Text("\(hidden) earlier steps")
                } else {
                    Text("Collapse steps")
                }
                MokunSymbolImage(name: expanded ? "chevron.up" : "chevron.down", pointSize: MokunIconSize.chevron, weight: .semibold)
                    .accessibilityHidden(true)
            }
            .font(MokunType.chatCaption(fontSize))
            .foregroundStyle(MokunTheme.inkMuted)
            .frame(minHeight: MokunControlSize.compactIcon)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityValue(Text("\(card.count) steps"))
    }

    private func glyph(_ phase: PresentationPhase) -> some View {
        let name: String
        let tint: Color
        switch phase {
        case .failed: (name, tint) = ("exclamationmark.triangle", MokunTheme.danger)
        case .running, .pending: (name, tint) = ("circle.dotted", MokunTheme.accent)
        case .cancelled: (name, tint) = ("minus.circle", MokunTheme.inkMuted)
        case .completed: (name, tint) = ("checkmark.circle", MokunTheme.inkMuted)
        }
        return MokunSymbolImage(name: name, pointSize: MokunIconSize.caption, weight: .medium)
            .foregroundStyle(tint)
            .accessibilityHidden(true)
    }
}

/// The header: what the card is, and where the run is.
struct BrowserCardHeader: View {
    let card: BrowserStepCard
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: "globe", pointSize: MokunIconSize.inline, weight: .medium)
                .foregroundStyle(MokunTheme.accent)
                .accessibilityHidden(true)
            (card.ownBrowser.map { Text(verbatim: $0) } ?? Text("Browser"))
                .font(MokunType.chatUi(fontSize, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
            Spacer(minLength: 8)
            BrowserCardStatus(card: card)
        }
        .padding(.horizontal, 16)
        .padding(.top, 14)
        .padding(.bottom, 12)
    }
}

/// "Working" with a breathing dot, "Done", "Failed" or "Ended", and the step count once beside it.
struct BrowserCardStatus: View {
    let card: BrowserStepCard

    private var outcome: BrowserCardPresentation.Outcome { BrowserCardPresentation.outcome(card) }

    var body: some View {
        MokunChip(tone: tone, size: .regular, systemImage: glyph) {
            HStack(spacing: 6) {
                if case .running = outcome {
                    MokunPulseDot(tint: MokunTheme.accent, size: MokunIconSize.statusDot, style: .breathing)
                        .frame(width: MokunIconSize.statusDot, height: MokunIconSize.statusDot)
                }
                Text("\(Text(verbatim: label)) · \(Text("\(card.count) steps"))")
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: Self.plainText(card)))
    }

    private var label: String {
        switch outcome {
        case .running: String(localized: "Working")
        case .finished: String(localized: "Done")
        case .failed: String(localized: "Failed")
        case .ended: String(localized: "Ended")
        }
    }

    private var glyph: String? {
        switch outcome {
        case .running: nil
        case .finished: "checkmark"
        case .failed: "exclamationmark.triangle"
        case .ended: "minus.circle"
        }
    }

    private var tone: MokunChipTone {
        switch outcome {
        case .running: .accent
        case .finished, .ended: .neutral
        case .failed: .danger
        }
    }

    static func plainText(_ card: BrowserStepCard) -> String {
        let count = String(localized: "\(card.count) steps")
        switch BrowserCardPresentation.outcome(card) {
        case .running: return "\(String(localized: "Working")), \(count)"
        case .finished: return "\(String(localized: "Done")), \(count)"
        case .failed: return "\(String(localized: "Failed")), \(count)"
        case .ended: return "\(String(localized: "Ended")), \(count)"
        }
    }
}

/// A mini browser window: an address strip (a quiet progress line under it while the run works) over the page.
struct BrowserCardWindow: View {
    let card: BrowserStepCard
    let address: String?
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous) }

    var body: some View {
        VStack(spacing: 0) {
            strip
            BrowserCardPreview(card: card)
        }
        .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
        .clipShape(shape)
        .overlay(shape.stroke(card.isRunning ? MokunTheme.accentFill.opacity(MokunOpacity.faint) : MokunTheme.borderSoft, lineWidth: 1))
        .mokunElevation(.raised)
        .contentShape(shape)
    }

    private var strip: some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: "globe", pointSize: MokunIconSize.caption, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
            Text(verbatim: address ?? "")
                .font(MokunType.chatCaption(fontSize))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
                .truncationMode(.middle)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12)
        .frame(height: MokunControlSize.compactIcon)
        .background(MokunTheme.panelBackground)
        .overlay(alignment: .bottom) { progress }
    }

    /// A hairline under the strip; while the run works an apricot band sweeps along it (still under Reduce Motion).
    private var progress: some View {
        ZStack {
            MokunTheme.borderSoft
            if card.isRunning {
                if reduceMotion {
                    MokunTheme.accent.opacity(MokunOpacity.dimmed)
                } else {
                    MokunShimmerSweep(
                        stops: [
                            .init(color: .clear, location: 0),
                            .init(color: MokunTheme.accent, location: 0.5),
                            .init(color: .clear, location: 1)
                        ],
                        cycleDuration: 2.6, bandFraction: 0.4)
                }
            }
        }
        .frame(height: 1.5)
    }
}
