import SwiftUI

/// What fills the preview while the model writes a page: a blueprint desk on
/// which layouts of the page's kind are sketched and morphed into one another (the sketch is
/// `DesignGeneratingSketch`), the live step and its elapsed time, and, once
/// the model has streamed some, the page source.
struct DesignGeneratingStage: View {
    let caption: String?
    /// When the turn began; the stage's own start when the turn doesn't say.
    let startedAt: Date?
    let source: DesignDraftSource?
    var kind = DesignGeneratingSketch.PageKind.unknown

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var appeared = Date()
    @State private var seed = Int.random(in: 0..<1000)
    @State private var flow = DesignGeneratingSourceFlow()

    /// Written characters at which the sketch has caught up with about two thirds of the page.
    private static let pageScale = 8000.0

    var body: some View {
        let label = caption ?? String(localized: "Thinking…")
        GeometryReader { proxy in
            let rect = DesignGeneratingSketch.sheetRect(in: proxy.size)
            ZStack {
                canvas
                DesignOverlayPill {
                    DesignGeneratingPulseDot()
                    Text(label)
                        .font(MokunType.chrome(MokunType.label, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    DesignGeneratingElapsed(since: startedAt ?? appeared)
                        .padding(.trailing, 6)
                }
                .frame(maxWidth: 480)
                .position(x: proxy.size.width / 2, y: min(rect.maxY + 34, proxy.size.height - 28))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onChange(of: source, initial: true) { _, source in
            if let source { flow.advance(to: source, at: Date().timeIntervalSince(appeared)) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(caption.map { String(localized: "Writing the page: \($0)") } ?? String(localized: "Loading the page"))
    }

    /// Live on the sheet's clock at 60 fps; paused (inactive window) or under Reduce Motion it
    /// shows the finished sketch at rest, never the blank sheet of time zero.
    @ViewBuilder private var canvas: some View {
        let name = source.map { URL(fileURLWithPath: $0.ref).lastPathComponent } ?? ""
        if reduceMotion || scenePhase != .active {
            DesignGeneratingCanvas(time: DesignGeneratingSketch.restingTime, seed: seed, build: nil, animated: false, fileName: name, flow: flow, kind: kind)
        } else {
            let build = source.map { 1 - exp(-Double($0.chars) / Self.pageScale) }
            TimelineView(.animation(minimumInterval: 1.0 / 60)) { context in
                DesignGeneratingCanvas(
                    time: context.date.timeIntervalSince(appeared), seed: seed, build: build, animated: true, fileName: name, flow: flow,
                    kind: kind
                )
            }
        }
    }
}

/// The accent dot beside the live step; breathes slowly while the stage is on screen.
private struct DesignGeneratingPulseDot: View {
    @State private var dimmed = false

    var body: some View {
        Circle()
            .fill(MokunTheme.accent)
            .frame(width: MokunIconSize.statusDot, height: MokunIconSize.statusDot)
            .opacity(dimmed ? 0.55 : 1)
            .animation(MokunMotion.breathe, value: dimmed)
            .onAppear { dimmed = true }
            .accessibilityHidden(true)
    }
}

/// Time since `since` as m:ss, counted once a second.
private struct DesignGeneratingElapsed: View {
    let since: Date

    var body: some View {
        TimelineView(.periodic(from: since, by: 1)) { context in
            Text(Self.label(seconds: context.date.timeIntervalSince(since)))
                .font(MokunType.mono(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .monospacedDigit()
        }
    }

    static func label(seconds: TimeInterval) -> String {
        Duration.seconds(Int64(max(0, seconds))).formatted(.time(pattern: .minuteSecond))
    }
}
