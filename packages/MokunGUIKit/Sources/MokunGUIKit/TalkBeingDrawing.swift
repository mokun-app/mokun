import SwiftUI

/// The being's own colors. It is art, not chrome: an apricot orb that reads the same on a light and
/// a dark window, so these are fixed values (the desk pet follows the same exemption).
private enum TalkBeingInk {
    static let highlight = rgb(0xFFE1C2)
    static let light = rgb(0xFFB67F)
    static let body = rgb(0xF58A45)
    static let deep = rgb(0xE07434)
    static let glow = rgb(0xF58A45)
    static let shade = rgb(0xA1500E)
    static let sheen = rgb(0xFFF4E6)
    static let eye = rgb(0x3A1D08)
    static let bubble = rgb(0xFFB67F)
    static let ring = rgb(0xEBC593)

    static func rgb(_ hex: UInt32) -> Color {
        Color(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: 1
        )
    }
}

/// Draws the being. One instance per view: it keeps the smoothing state between frames.
public final class TalkBeingRenderer {
    private let dynamics = TalkBeingDynamics()

    public init() {}

    /// The canvas a being needs around its orb for rings and thought bubbles, as a multiple of the
    /// orb's diameter.
    public static let stageFactor: CGFloat = 2.1

    /// Draws the being centered in `canvas`; the orb is `orbSize` points across.
    public func draw(
        _ graphics: GraphicsContext,
        canvas: CGSize,
        orbSize: CGFloat,
        time: TimeInterval,
        phase: TalkBeingPhase,
        level: Double?,
        reduceMotion: Bool
    ) {
        let pose = dynamics.pose(phase: phase, time: time, level: level, reduceMotion: reduceMotion)
        let unit = orbSize / 210
        var context = graphics
        context.translateBy(x: canvas.width / 2, y: canvas.height / 2)
        drawRings(pose, in: &context, unit: unit)
        drawBody(pose, in: context, unit: unit)
        drawBubbles(pose, in: &context, unit: unit)
    }

    // MARK: Parts (origin at the orb's center, units scaled by `unit`)

    private func drawRings(_ pose: TalkBeingPose, in context: inout GraphicsContext, unit: CGFloat) {
        for ring in pose.rings where ring.opacity > 0.001 {
            let side = 220 * unit * ring.scale
            let rect = CGRect(x: -side / 2, y: -side / 2, width: side, height: side)
            context.stroke(
                Path(ellipseIn: rect),
                with: .color(TalkBeingInk.ring.opacity(ring.opacity)),
                lineWidth: 2
            )
        }
    }

    private func drawBody(_ pose: TalkBeingPose, in graphics: GraphicsContext, unit: CGFloat) {
        var context = graphics
        context.rotate(by: .radians(pose.tilt))
        context.scaleBy(x: pose.bodyX * pose.held, y: pose.bodyY * pose.held)
        let side = 210 * unit
        let rect = CGRect(x: -side / 2, y: -side / 2, width: side, height: side)
        let shape = Self.blob(in: rect, radii: pose.radii)

        // Soft apricot glow below, as a radial falloff (a blurred copy would redo the blur every frame).
        let glowCenter = CGPoint(x: 0, y: 30 * unit)
        let glowRadius = 175 * unit
        context.fill(
            Path(ellipseIn: CGRect(
                x: glowCenter.x - glowRadius, y: glowCenter.y - glowRadius,
                width: glowRadius * 2, height: glowRadius * 2
            )),
            with: .radialGradient(
                Gradient(stops: [
                    .init(color: TalkBeingInk.glow.opacity(0.32), location: 0),
                    .init(color: TalkBeingInk.glow.opacity(0.2), location: 0.5),
                    .init(color: TalkBeingInk.glow.opacity(0), location: 1)
                ]),
                center: glowCenter, startRadius: 0, endRadius: glowRadius
            )
        )

        context.fill(
            shape,
            with: .radialGradient(
                Gradient(stops: [
                    .init(color: TalkBeingInk.highlight, location: 0),
                    .init(color: TalkBeingInk.light, location: 0.3),
                    .init(color: TalkBeingInk.body, location: 0.72),
                    .init(color: TalkBeingInk.deep, location: 1)
                ]),
                center: CGPoint(x: rect.minX + rect.width * 0.34, y: rect.minY + rect.height * 0.28),
                startRadius: 0, endRadius: rect.width * 0.977
            )
        )

        var clipped = context
        clipped.clip(to: shape)
        // Inner shade toward the bottom right.
        clipped.fill(
            Path(rect.insetBy(dx: -side, dy: -side)),
            with: .radialGradient(
                Gradient(stops: [
                    .init(color: TalkBeingInk.shade.opacity(0), location: 0.55),
                    .init(color: TalkBeingInk.shade.opacity(0.25), location: 1)
                ]),
                center: CGPoint(x: -14 * unit, y: -20 * unit), startRadius: 0, endRadius: 135 * unit
            )
        )
        if pose.sheen > 0.001 { drawSheen(pose, in: clipped, rect: rect) }
        drawEyes(pose, in: context, unit: unit)
    }

    /// A light band, 2.5 orbs wide, that slides left to right across the surface.
    private func drawSheen(_ pose: TalkBeingPose, in context: GraphicsContext, rect: CGRect) {
        let width = rect.width * 2.5
        let x = 1.6 - 2.2 * pose.sheenProgress
        let left = rect.minX - 1.5 * rect.width * x
        let center = CGPoint(x: left + width / 2, y: rect.midY)
        let angle = 115 * Double.pi / 180
        let direction = CGVector(dx: sin(angle), dy: -cos(angle))
        let length = abs(width * sin(angle)) + abs(rect.height * cos(angle))
        let start = CGPoint(x: center.x - direction.dx * length / 2, y: center.y - direction.dy * length / 2)
        let end = CGPoint(x: center.x + direction.dx * length / 2, y: center.y + direction.dy * length / 2)
        let band = TalkBeingInk.sheen.opacity(0.55 * pose.sheen)
        context.fill(
            Path(CGRect(x: left, y: rect.minY, width: width, height: rect.height)),
            with: .linearGradient(
                Gradient(stops: [
                    .init(color: TalkBeingInk.sheen.opacity(0), location: 0.35),
                    .init(color: band, location: 0.5),
                    .init(color: TalkBeingInk.sheen.opacity(0), location: 0.65)
                ]),
                startPoint: start, endPoint: end
            )
        )
    }

    private func drawEyes(_ pose: TalkBeingPose, in context: GraphicsContext, unit: CGFloat) {
        let width = 14 * unit
        let height = max(1, pose.eyeHeight * pose.blink) * unit
        for side in [-1.0, 1.0] {
            let center = CGPoint(
                x: (side * 22 + pose.lookX) * unit,
                y: (-pose.eyeLift + pose.lookY) * unit
            )
            let rect = CGRect(x: center.x - width / 2, y: center.y - height / 2, width: width, height: height)
            let radius = min(8 * unit, width / 2, height / 2)
            context.fill(
                Path(roundedRect: rect, cornerRadius: radius, style: .continuous),
                with: .color(TalkBeingInk.eye)
            )
        }
    }

    /// Three dots growing toward the top right, one after another.
    private func drawBubbles(_ pose: TalkBeingPose, in context: inout GraphicsContext, unit: CGFloat) {
        let spots: [(x: Double, y: Double, diameter: Double)] = [(79, -67, 10), (99.5, -92.5, 15), (117, -125, 22)]
        for (spot, bubble) in zip(spots, pose.bubbles) where bubble.opacity > 0.001 {
            let diameter = spot.diameter * bubble.scale * unit
            let center = CGPoint(x: spot.x * unit, y: (spot.y + bubble.rise) * unit)
            context.fill(
                Path(ellipseIn: CGRect(
                    x: center.x - diameter / 2, y: center.y - diameter / 2, width: diameter, height: diameter
                )),
                with: .color(TalkBeingInk.bubble.opacity(bubble.opacity))
            )
        }
    }

    // MARK: Shape

    private static let kappa = 0.5522847498

    /// A rounded rectangle with a different elliptical radius per corner, as CSS `border-radius`
    /// draws it; `radii` are percentages of the width and height.
    static func blob(in rect: CGRect, radii: [Double]) -> Path {
        guard radii.count == 8 else { return Path(ellipseIn: rect) }
        let w = rect.width, h = rect.height
        let tlx = w * radii[0] / 100, trx = w * radii[1] / 100, brx = w * radii[2] / 100, blx = w * radii[3] / 100
        let tly = h * radii[4] / 100, try_ = h * radii[5] / 100, bry = h * radii[6] / 100, bly = h * radii[7] / 100
        let k = kappa
        var p = Path()
        p.move(to: CGPoint(x: rect.minX + tlx, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.maxX - trx, y: rect.minY))
        p.addCurve(
            to: CGPoint(x: rect.maxX, y: rect.minY + try_),
            control1: CGPoint(x: rect.maxX - trx + trx * k, y: rect.minY),
            control2: CGPoint(x: rect.maxX, y: rect.minY + try_ - try_ * k)
        )
        p.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - bry))
        p.addCurve(
            to: CGPoint(x: rect.maxX - brx, y: rect.maxY),
            control1: CGPoint(x: rect.maxX, y: rect.maxY - bry + bry * k),
            control2: CGPoint(x: rect.maxX - brx + brx * k, y: rect.maxY)
        )
        p.addLine(to: CGPoint(x: rect.minX + blx, y: rect.maxY))
        p.addCurve(
            to: CGPoint(x: rect.minX, y: rect.maxY - bly),
            control1: CGPoint(x: rect.minX + blx - blx * k, y: rect.maxY),
            control2: CGPoint(x: rect.minX, y: rect.maxY - bly + bly * k)
        )
        p.addLine(to: CGPoint(x: rect.minX, y: rect.minY + tly))
        p.addCurve(
            to: CGPoint(x: rect.minX + tlx, y: rect.minY),
            control1: CGPoint(x: rect.minX, y: rect.minY + tly - tly * k),
            control2: CGPoint(x: rect.minX + tlx - tlx * k, y: rect.minY)
        )
        p.closeSubpath()
        return p
    }
}
