import SwiftUI

/// The agent's pointer and target frame over the streamed page. Decorative: the dock announces.
/// Colours are the light palette whatever the app theme, as the page's own do not follow it.
struct BrowserAgentOverlay: View {
    let intent: BrowserPaneState.AgentIntent?
    let driving: Bool
    let imageRect: CGRect
    let viewport: CGSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown: BrowserPaneState.AgentIntent?
    @State private var idle = false
    @State private var ring = 0

    var body: some View {
        ZStack(alignment: .topLeading) {
            if let shown, !idle || driving, let target = rect(shown.rect), let tip = tip(of: shown) {
                if target.width > 0 || target.height > 0 { frame(target) }
                if let end = shown.to.flatMap({ rect($0) }), shown.verb == .drag { trail(from: tip, to: CGPoint(x: end.midX, y: end.midY)) }
                if ring > 0, !driving, shown.verb == .click, !reduceMotion { BrowserAgentRing().id(ring).position(tip) }
                BrowserAgentPointer(driving: driving, pressed: shown.verb == .click && ring > 0)
                    .position(tip)
                    .animation(reduceMotion ? nil : .timingCurve(0.2, 0.8, 0.2, 1, duration: glide(shown, tip)), value: tip)
                    .transition(.opacity)
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: idle)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onChange(of: intent, initial: true) { _, new in
            guard let new, new.seq != shown?.seq else { return }
            shown = new
            idle = false
            ring += 1
        }
        .task(id: shown?.seq) {
            try? await Task.sleep(for: BrowserAgentGeometry.idleFade)
            idle = true
        }
    }

    private func rect(_ region: BrowserPaneState.AgentIntent.Region) -> CGRect? {
        BrowserAgentGeometry.surfaceRect(region.cgRect, imageRect: imageRect, viewport: viewport)
    }

    private func tip(of intent: BrowserPaneState.AgentIntent) -> CGPoint? {
        let region = intent.verb == .drag ? (intent.to ?? intent.rect) : intent.rect
        return BrowserAgentGeometry.tip(of: region.cgRect, imageRect: imageRect, viewport: viewport)
    }

    private func glide(_ intent: BrowserPaneState.AgentIntent, _ tip: CGPoint) -> Double {
        BrowserAgentGeometry.glide(distance: hypot(tip.x - imageRect.midX, tip.y - imageRect.midY))
    }

    private func frame(_ target: CGRect) -> some View {
        let color = driving ? CompanionTheme.onPage(CompanionTheme.inkMuted) : CompanionTheme.onPage(CompanionTheme.accent)
        return RoundedRectangle(cornerRadius: CompanionRadius.badge, style: .continuous)
            .strokeBorder(color, lineWidth: 2)
            .background(color.opacity(CompanionOpacity.tint), in: RoundedRectangle(cornerRadius: CompanionRadius.badge, style: .continuous))
            .frame(width: max(target.width, 8), height: max(target.height, 8))
            .position(x: target.midX, y: target.midY)
    }

    private func trail(from start: CGPoint, to end: CGPoint) -> some View {
        Path { path in
            path.move(to: start)
            path.addLine(to: end)
        }
        .stroke(CompanionTheme.onPage(CompanionTheme.accent), style: StrokeStyle(lineWidth: 2, lineCap: .round, dash: [4, 4]))
    }
}

/// The click ring: one pulse where the pointer lands.
private struct BrowserAgentRing: View {
    @State private var grown = false

    var body: some View {
        Circle()
            .stroke(CompanionTheme.onPage(CompanionTheme.accent), lineWidth: 2)
            .frame(width: 28, height: 28)
            .scaleEffect(grown ? 1.5 : 0.4)
            .opacity(grown ? 0 : 1)
            .onAppear { withAnimation(.easeOut(duration: 0.28)) { grown = true } }
    }
}

/// The arrow (24 grid, drawn twice: ink contour under the apricot body) and the `>_ Mokun` label.
/// `.position` places the view's centre, so the arrow's rounded tip is offset onto the target.
struct BrowserAgentPointer: View {
    let driving: Bool
    let pressed: Bool

    private static let arrow: CGFloat = 20
    private static let hotspot = CGPoint(x: 2.8, y: 1.6)
    private static let box = CGSize(width: 120, height: 40)

    var body: some View {
        let scale = Self.arrow / 24
        let fill = driving ? CompanionTheme.onPage(CompanionTheme.inkMuted) : CompanionTheme.onPage(CompanionTheme.accentFill)
        let ink = CompanionTheme.onPage(CompanionTheme.onAccent)
        let tip = CGPoint(x: Self.hotspot.x * scale, y: Self.hotspot.y * scale)
        ZStack(alignment: .topLeading) {
            ZStack {
                BrowserAgentArrow().stroke(ink, style: StrokeStyle(lineWidth: 6.6, lineJoin: .round))
                BrowserAgentArrow().fill(fill)
                BrowserAgentArrow().stroke(fill, style: StrokeStyle(lineWidth: 3, lineJoin: .round))
            }
            .frame(width: 24, height: 24)
            .scaleEffect(scale * (pressed ? 0.92 : 1), anchor: .topLeading)
            .shadow(color: CompanionTheme.shadowInk.opacity(CompanionOpacity.tintStrong), radius: 2, y: 1)
            label(ink: ink)
                .offset(x: 14, y: 16)
        }
        .frame(width: Self.box.width, height: Self.box.height, alignment: .topLeading)
        .offset(x: Self.box.width / 2 - tip.x, y: Self.box.height / 2 - tip.y)
    }

    private func label(ink: Color) -> some View {
        HStack(spacing: CompanionSpace.s4) {
            Text(verbatim: ">_")
            if driving { Text("paused") } else { Text(verbatim: "Mokun") }
        }
        .companionFont(CompanionTheme.mono(CompanionType.micro, weight: .semibold))
        .foregroundStyle(CompanionTheme.onPage(CompanionTheme.panelBackground))
        .lineLimit(1)
        .padding(.horizontal, CompanionSpace.s6)
        .frame(height: CompanionSpace.s20)
        .background(ink, in: Capsule())
        .overlay(Capsule().strokeBorder(CompanionTheme.onPage(CompanionTheme.panelBackground), lineWidth: 1))
        .fixedSize()
    }
}

struct BrowserAgentArrow: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: 5, y: 4))
        path.addLine(to: CGPoint(x: 19, y: 10.8))
        path.addQuadCurve(to: CGPoint(x: 11, y: 19), control: CGPoint(x: 13.2, y: 12.4))
        path.closeSubpath()
        return path
    }
}
