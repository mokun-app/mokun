import SwiftUI

/// The cursor's arrow on a 24 grid: a wide pointer with round corners and a curved notch.
struct BrowserAgentArrowShape: Shape {
    func path(in rect: CGRect) -> Path {
        let scale = rect.width / BrowserAgentCursorSpec.grid
        func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: rect.minX + x * scale, y: rect.minY + y * scale)
        }
        var path = Path()
        path.move(to: point(5, 4))
        path.addLine(to: point(19, 10.8))
        path.addQuadCurve(to: point(11, 19), control: point(13.2, 12.4))
        path.closeSubpath()
        return path
    }
}

enum BrowserAgentCursorSpec {
    static let grid: CGFloat = 24
    /// The arrow's rounded tip on the grid.
    static let hotspot = CGPoint(x: 2.8, y: 1.6)
    /// The label's offset from the tip.
    static let labelOffset = CGSize(width: 14, height: 16)
    static let contourWidth: CGFloat = 6.6
    static let bodyWidth: CGFloat = 3
    static let pressedScale: CGFloat = 0.92
    static let parkedOpacity: Double = 0.45
    static let ringDiameter: CGFloat = 28
    static let frameInflation: CGFloat = 4
    static let frameLine: CGFloat = 2
    static let haloLine: CGFloat = 5
    /// The distance from the tip the dock keeps clear of a point target.
    static let reach: CGFloat = 24
    static let blinkPeriod: TimeInterval = 0.53
}

/// The arrow itself: an ink contour under the body, in the light palette's values.
struct BrowserAgentArrow: View {
    var isPaused = false

    var body: some View {
        let shape = BrowserAgentArrowShape()
        let ink = isPaused ? MokunTheme.pageInkSecondary : MokunTheme.pageOnAccent
        let body = isPaused ? MokunTheme.pageBorder : MokunTheme.pageAccentFill
        ZStack {
            shape.fill(ink)
                .overlay(shape.stroke(ink, style: StrokeStyle(lineWidth: BrowserAgentCursorSpec.contourWidth, lineJoin: .round)))
            shape.fill(body)
                .overlay(shape.stroke(body, style: StrokeStyle(lineWidth: BrowserAgentCursorSpec.bodyWidth, lineJoin: .round)))
        }
        .frame(width: BrowserAgentCursorSpec.grid, height: BrowserAgentCursorSpec.grid)
        .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.dimmed), radius: 1.5, y: 1)
    }
}

/// On / off with the caret's rhythm; always on under Reduce Motion.
struct BrowserAgentBlink<Content: View>: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ViewBuilder let content: (Bool) -> Content

    var body: some View {
        if reduceMotion {
            content(true)
        } else {
            TimelineView(.periodic(from: .now, by: BrowserAgentCursorSpec.blinkPeriod)) { context in
                let tick = Int(context.date.timeIntervalSinceReferenceDate / BrowserAgentCursorSpec.blinkPeriod)
                content(tick.isMultiple(of: 2))
            }
        }
    }
}

/// `>_ Mokun` and what the agent does; the underscore blinks while it waits.
struct BrowserAgentCursorLabel: View {
    let verb: String
    var isPaused = false
    var isWaiting = false

    var body: some View {
        let shape = Capsule(style: .continuous)
        Group {
            if isPaused {
                Text("Paused")
                    .foregroundStyle(MokunTheme.pageInkSecondary)
            } else {
                HStack(spacing: 4) {
                    HStack(spacing: 0) {
                        Text(verbatim: ">")
                        BrowserAgentBlink { on in Text(verbatim: "_").opacity(isWaiting && !on ? 0 : 1) }
                    }
                    Text("Mokun")
                    Text(verb)
                }
                .foregroundStyle(MokunTheme.pagePanel)
            }
        }
        .font(MokunType.chrome(MokunType.badge, weight: .semibold))
        .lineLimit(1)
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(shape.fill(isPaused ? MokunTheme.pagePanel : MokunTheme.pageOnAccent))
        .overlay(shape.stroke(isPaused ? MokunTheme.pageBorder : MokunTheme.pagePanel.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.faint), radius: 1.5, y: 1)
        .fixedSize()
    }
}

/// One click ring, growing out of the click point and gone after 280 ms.
private struct BrowserAgentRing: View {
    @State private var spread = false

    var body: some View {
        Circle()
            .stroke(MokunTheme.pageAccent, lineWidth: BrowserAgentCursorSpec.frameLine)
            .frame(width: BrowserAgentCursorSpec.ringDiameter, height: BrowserAgentCursorSpec.ringDiameter)
            .scaleEffect(spread ? 1 : 0.2)
            .opacity(spread ? 0 : 0.9)
            .onAppear { withAnimation(MokunMotion.ring) { spread = true } }
    }
}

/// The target's 2 pt frame with its halo.
private struct BrowserAgentTargetFrame: View {
    let frame: CGRect
    let isTyping: Bool

    var body: some View {
        let box = frame.insetBy(dx: -BrowserAgentCursorSpec.frameInflation, dy: -BrowserAgentCursorSpec.frameInflation)
        let shape = RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
        ZStack {
            shape.stroke(MokunTheme.pageAccent.opacity(MokunOpacity.tintStrong), lineWidth: BrowserAgentCursorSpec.haloLine)
                .padding(-BrowserAgentCursorSpec.frameLine)
            shape.stroke(MokunTheme.pageAccent, lineWidth: BrowserAgentCursorSpec.frameLine)
            if isTyping {
                BrowserAgentBlink { on in
                    Capsule()
                        .fill(MokunTheme.pageAccent)
                        .frame(width: BrowserAgentCursorSpec.frameLine, height: max(box.height - 12, 0))
                        .opacity(on ? 1 : 0)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.leading, 8)
                }
            }
        }
        .frame(width: box.width, height: box.height)
        .position(x: box.midX, y: box.midY)
    }
}

/// The agent cursor over the page: target frame, drag trail, click ring, arrow and label. It never
/// takes a click, and VoiceOver skips it (the dock announces).
struct BrowserAgentCursorLayer: View {
    let model: BrowserAgentCursorModel
    /// Where the label is pulled back in; never a size for the layer itself.
    let area: CGSize
    @State private var labelSize: CGSize = .zero

    var body: some View {
        ZStack(alignment: .topLeading) {
            if let target = model.target, let intent = model.intent {
                if let frame = target.frame {
                    BrowserAgentTargetFrame(frame: frame, isTyping: intent.kind == .type && model.hasArrived)
                }
                if let end = target.dragEnd {
                    Path { path in
                        path.move(to: target.hotspot)
                        path.addLine(to: end)
                    }
                    .stroke(
                        MokunTheme.pageAccent.opacity(MokunOpacity.dimmed),
                        style: StrokeStyle(lineWidth: BrowserAgentCursorSpec.frameLine, lineCap: .round, dash: [1, 7]))
                }
                if model.ringKey > 0 {
                    BrowserAgentRing()
                        .id(model.ringKey)
                        .position(target.hotspot)
                }
                arrow(intent: intent)
                label(intent: intent)
            }
        }
        // Fills the page area it overlays; framed to a measured size it would hold the area at its old size.
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .opacity(model.isVisible ? 1 : 0)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func arrow(intent: BrowserPaneAgentIntent) -> some View {
        let parked = intent.kind == .type && model.hasArrived
        return BrowserAgentArrow(isPaused: model.isPaused)
            .scaleEffect(
                model.isPressed ? BrowserAgentCursorSpec.pressedScale : 1,
                anchor: UnitPoint(
                    x: BrowserAgentCursorSpec.hotspot.x / BrowserAgentCursorSpec.grid,
                    y: BrowserAgentCursorSpec.hotspot.y / BrowserAgentCursorSpec.grid))
            .opacity(parked && !model.isPaused ? BrowserAgentCursorSpec.parkedOpacity : 1)
            .animation(MokunMotion.standard, value: parked)
            .offset(
                x: model.position.x - BrowserAgentCursorSpec.hotspot.x,
                y: model.position.y - BrowserAgentCursorSpec.hotspot.y)
    }

    private func label(intent: BrowserPaneAgentIntent) -> some View {
        let origin = labelOrigin()
        return BrowserAgentCursorLabel(verb: intent.kind.text, isPaused: model.isPaused, isWaiting: model.hasArrived)
            .onGeometryChange(for: CGSize.self) { $0.size } action: { labelSize = $0 }
            .offset(x: origin.x, y: origin.y)
    }

    /// Right of and below the tip, pulled back in where the page area ends.
    private func labelOrigin() -> CGPoint {
        let x = model.position.x + BrowserAgentCursorSpec.labelOffset.width
        let y = model.position.y + BrowserAgentCursorSpec.labelOffset.height
        return CGPoint(
            x: max(0, min(x, area.width - labelSize.width)),
            y: max(0, min(y, area.height - labelSize.height)))
    }
}
