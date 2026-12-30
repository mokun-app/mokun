// Views/Chat/CompanionPetView.swift
// The desk pet: the app icon's coffee cup (`>_` face, steam, heart) drawn live
// so it can react to the agent. Behavior and per-frame motion live in
// `CompanionPetBehavior.swift`; this file only hosts and draws.

import SwiftUI

/// Composer perch: stands on the prompt card's top-trailing edge and reserves
/// its own strip above it, so the transcript ends above the pet instead of
/// running underneath. Reads the runtime mood and the Appearance toggle;
/// collapses to zero height when off or while talk mode has the stage (it has
/// its own speaking figure). Running sub-agents' cups stand left of
/// the pet. Place it directly above the composer with a higher `zIndex` so the
/// feet draw over the card border.
struct CompanionPetPerch: View {
    /// Frame points below the cup's base (y 57.5 of 64 → 6pt at 56pt) — they
    /// overlap the card so the cup stands on its border.
    static let footOverlap: CGFloat = 6
    static let trailingInset: CGFloat = 16

    @Environment(MokunAPIService.self) private var apiService
    @AppStorage(MokunDefaultsKey.companionPetEnabled) private var enabled = MokunDefaultsKey.Default.companionPetEnabled
    var talking = false
    let composer: ChatInputViewModel

    private var showsPet: Bool { enabled && !talking }

    var body: some View {
        // The cups stand level with the pet's feet; the pet's own negative inset
        // lowers its frame below the strip, so the cups need none.
        HStack(alignment: .bottom, spacing: 0) {
            SubAgentCups()
            if showsPet {
                // `chromeState` is not woken by streaming, rail or transcript
                // patches — the pet re-renders only when chrome state moves.
                CompanionPetView(mood: CompanionPetMood(wire: apiService.chromeState?.companionMood))
                    .padding(.bottom, -Self.footOverlap)
                    .transition(.scale(scale: 0.4, anchor: .bottom).combined(with: .opacity))
            }
        }
        .padding(.trailing, Self.trailingInset)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .animation(MokunMotion.pop, value: showsPet)
        // In front of the composer's card, behind the list that opens above it.
        .zIndex(composer.showsList ? 0 : 1)
    }
}

struct CompanionPetView: View {
    let mood: CompanionPetMood
    var size: CGFloat = 56

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var behavior = CompanionPetBehavior()
    @State private var clockOrigin = Date()

    private var frameInterval: TimeInterval {
        if reduceMotion { return 1 }
        return mood.isBusy ? 1.0 / 30 : 1.0 / 15
    }

    var body: some View {
        // The frame clock runs in the canvas's own layer: a tick must not
        // re-render the window the transcript lives in.
        MokunLayerCanvas(frameInterval: frameInterval, paused: scenePhase != .active) {
            [behavior, clockOrigin, reduceMotion] graphics, canvasSize, now in
            let time = now.timeIntervalSince(clockOrigin)
            let motion = CompanionPetMotion.frame(
                pose: behavior.pose(at: now),
                time: time,
                celebrationAge: behavior.celebrationAge(at: now),
                patProgress: behavior.patProgress(at: now),
                reduceMotion: reduceMotion
            )
            CompanionPetRenderer.draw(motion, time: reduceMotion ? 0 : time, in: graphics, size: canvasSize)
        }
        .frame(width: size, height: size)
        .contentShape(Rectangle())
        .mokunTapAction(takesFocus: false) { behavior.pat(at: Date()) }
        .onChange(of: mood, initial: true) { _, next in behavior.observe(next, at: Date()) }
        .help(behavior.pose(at: Date()).accessibilityDescription)
        .accessibilityElement()
        .accessibilityLabel("Desk pet")
        .accessibilityValue(behavior.pose(at: Date()).accessibilityDescription)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { behavior.pat(at: Date()) }
    }
}

/// Draws one frame in a 64×64 design space scaled to the canvas.
enum CompanionPetRenderer {
    /// Body shade and cup-rim shadow share one strength so the two read as the same light.
    private static let shadeAlpha = 0.24
    private static let cream = Color(red: 0.99, green: 0.95, blue: 0.89)
    private static let outline = Color(red: 0.47, green: 0.29, blue: 0.18)
    private static let coffee = Color(red: 0.36, green: 0.21, blue: 0.13)
    private static let coffeeLit = Color(red: 0.45, green: 0.32, blue: 0.25)
    private static let coffeeDeep = Color(red: 0.33, green: 0.2, blue: 0.12)
    private static let coffeeGlint = Color(red: 0.71, green: 0.59, blue: 0.48)
    private static let creamLit = Color(red: 1.0, green: 0.996, blue: 0.98)
    private static let creamMid = Color(red: 0.953, green: 0.878, blue: 0.769)
    private static let creamShade = Color(red: 0.91, green: 0.812, blue: 0.678)
    private static let innerShade = Color(red: 0.89, green: 0.788, blue: 0.651)
    private static let bodyShade = Color(red: 0.725, green: 0.506, blue: 0.322)
    private static let handleLight = Color(red: 0.659, green: 0.447, blue: 0.29)
    /// Steam is the brand apricot (`accentFill` bottom / fill / top, light values). Fixed rather
    /// than themed: the sub-agent cups beside the pet are SVGs that cannot follow the theme.
    private static let steamBase = Color(red: 0.922, green: 0.655, blue: 0.447)
    private static let steamMid = Color(red: 0.937, green: 0.69, blue: 0.502)
    private static let steamTop = Color(red: 0.957, green: 0.725, blue: 0.553)
    /// Glyph-sized marks need the line accent; the fill apricot is too pale for 5pt text.
    private static let spark = Color(red: 0.745, green: 0.455, blue: 0.18)
    private static let mutedSteam = Color(red: 0.62, green: 0.60, blue: 0.58)
    private static let heart = Color(red: 0.88, green: 0.46, blue: 0.31)
    private static let blush = Color(red: 0.95, green: 0.60, blue: 0.54)
    private static let blushCore = Color(red: 0.93, green: 0.48, blue: 0.41)
    private static let ink = Color(red: 0.23, green: 0.14, blue: 0.09)
    private static let drop = Color(red: 0.50, green: 0.72, blue: 0.90)

    private static let line = StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round)
    private static let face = StrokeStyle(lineWidth: 2.3, lineCap: .round, lineJoin: .round)

    static func draw(_ m: CompanionPetMotion, time: Double, in graphics: GraphicsContext, size: CGSize) {
        var ctx = graphics
        let scale = min(size.width, size.height) / 64
        ctx.scaleBy(x: scale, y: scale)

        var cup = ctx
        cup.translateBy(x: 29 + m.offsetX, y: 57.5 + m.offsetY)
        cup.rotate(by: .degrees(m.tiltDegrees))
        cup.scaleBy(x: 1 + (1 - m.squashY) * 0.6, y: m.squashY)
        cup.translateBy(x: -29, y: -57.5)

        drawCup(in: cup)
        drawFace(m, in: cup)
        drawSteam(m, time: time, in: cup)
        if m.sparks { drawSparks(time: time, in: cup) }

        var overlay = ctx
        overlay.translateBy(x: m.offsetX, y: m.offsetY * 0.5)
        drawBubble(m, in: overlay)
        if let pat = m.patHearts { drawPatHearts(progress: pat, in: overlay) }
    }

    /// Bellied, almost spherical mug with a narrower mouth and a round handle
    /// set high on the side (the soft stoneware look), filled with the icon's coffee.
    /// Lit from the upper left like the sub-agent cups: one gradient, one highlight,
    /// one shade band on the body; the rim casts a shadow on the coffee.
    private static func drawCup(in ctx: GraphicsContext) {
        ctx.stroke(Path(ellipseIn: CGRect(x: 45, y: 31, width: 12, height: 12)), with: .color(outline), lineWidth: 3.4)
        var handleGlint = Path()
        handleGlint.addArc(
            center: CGPoint(x: 51, y: 37), radius: 6.4,
            startAngle: .degrees(-78), endAngle: .degrees(-14), clockwise: false
        )
        ctx.stroke(handleGlint, with: .color(handleLight), style: StrokeStyle(lineWidth: 1, lineCap: .round))

        var body = Path()
        body.move(to: CGPoint(x: 14.5, y: 25))
        body.addCurve(to: CGPoint(x: 12.5, y: 49.5), control1: CGPoint(x: 8.5, y: 29), control2: CGPoint(x: 7.5, y: 41))
        body.addCurve(to: CGPoint(x: 29, y: 57.5), control1: CGPoint(x: 16.5, y: 55.5), control2: CGPoint(x: 22.5, y: 57.5))
        body.addCurve(to: CGPoint(x: 45.5, y: 49.5), control1: CGPoint(x: 35.5, y: 57.5), control2: CGPoint(x: 41.5, y: 55.5))
        body.addCurve(to: CGPoint(x: 43.5, y: 25), control1: CGPoint(x: 50.5, y: 41), control2: CGPoint(x: 49.5, y: 29))
        body.closeSubpath()
        fillBoxRadial(
            body, in: ctx,
            stops: [
                .init(color: creamLit, location: 0),
                .init(color: cream, location: 0.4),
                .init(color: creamMid, location: 0.8),
                .init(color: creamShade, location: 1),
            ],
            center: UnitPoint(x: 0.3, y: 0.2), radius: 0.95
        )

        var shade = Path()
        shade.move(to: CGPoint(x: 43.5, y: 25))
        shade.addCurve(to: CGPoint(x: 45.5, y: 49.5), control1: CGPoint(x: 49.5, y: 29), control2: CGPoint(x: 50.5, y: 41))
        shade.addCurve(to: CGPoint(x: 29, y: 57.5), control1: CGPoint(x: 41.5, y: 55.5), control2: CGPoint(x: 35.5, y: 57.5))
        shade.addCurve(to: CGPoint(x: 42, y: 48.4), control1: CGPoint(x: 35, y: 56.2), control2: CGPoint(x: 39.4, y: 53.6))
        shade.addCurve(to: CGPoint(x: 41, y: 26), control1: CGPoint(x: 45.6, y: 41), control2: CGPoint(x: 45.4, y: 31.4))
        shade.closeSubpath()
        ctx.fill(shade, with: .color(bodyShade.opacity(Self.shadeAlpha)))

        var gloss = Path()
        gloss.move(to: CGPoint(x: 13.4, y: 31.2))
        gloss.addCurve(to: CGPoint(x: 13.6, y: 44.6), control1: CGPoint(x: 11.8, y: 35.4), control2: CGPoint(x: 11.9, y: 40.6))
        ctx.stroke(gloss, with: .color(.white.opacity(MokunOpacity.nearSolid)), style: StrokeStyle(lineWidth: 1.8, lineCap: .round))
        ctx.stroke(body, with: .color(outline), style: line)

        let rim = Path(ellipseIn: CGRect(x: 14.5, y: 21.4, width: 29, height: 7.2))
        ctx.fill(
            rim,
            with: .linearGradient(
                Gradient(stops: [
                    .init(color: innerShade, location: 0),
                    .init(color: cream, location: 0.55),
                    .init(color: creamLit, location: 1),
                ]),
                startPoint: CGPoint(x: 14.5, y: 25), endPoint: CGPoint(x: 43.5, y: 25)
            )
        )
        ctx.stroke(rim, with: .color(outline), style: line)
        fillBoxRadial(
            Path(ellipseIn: CGRect(x: 17.2, y: 23, width: 23.6, height: 5.2)), in: ctx,
            stops: [
                .init(color: coffeeLit, location: 0),
                .init(color: coffee, location: 0.6),
                .init(color: coffeeDeep, location: 1),
            ],
            center: UnitPoint(x: 0.4, y: 0.62), radius: 0.62
        )
        // The rim's shadow on the coffee: the back half of the surface minus a flatter half.
        var rimShadow = halfEllipse(center: CGPoint(x: 29, y: 25.6), rx: 11.8, ry: 2.6)
        rimShadow.addPath(halfEllipse(center: CGPoint(x: 29, y: 25.6), rx: 11.8, ry: 1.1))
        ctx.fill(rimShadow, with: .color(ink.opacity(Self.shadeAlpha)), style: FillStyle(eoFill: true))
        ctx.fill(Path(ellipseIn: CGRect(x: 21.7, y: 25.8, width: 6.6, height: 1.3)), with: .color(coffeeGlint.opacity(0.85)))

        for x in [16.1, 40.9] {
            fillBoxRadial(
                Path(ellipseIn: CGRect(x: x - 3, y: 44.7, width: 6, height: 3.6)), in: ctx,
                stops: [
                    .init(color: blushCore.opacity(MokunOpacity.nearSolid), location: 0),
                    .init(color: blush.opacity(MokunOpacity.dimmed), location: 0.5),
                    .init(color: blush.opacity(0), location: 1),
                ]
            )
        }
    }

    /// Fills `path` with a radial gradient laid out in the path's own bounding box
    /// (centre and radius in unit coordinates), so it stretches with a flat ellipse.
    private static func fillBoxRadial(
        _ path: Path,
        in ctx: GraphicsContext,
        stops: [Gradient.Stop],
        center: UnitPoint = .center,
        radius: Double = 0.5
    ) {
        let box = path.cgPath.boundingBoxOfPath
        guard box.width > 0, box.height > 0 else { return }
        var unit = ctx
        unit.translateBy(x: box.minX, y: box.minY)
        unit.scaleBy(x: box.width, y: box.height)
        let toUnit = CGAffineTransform(scaleX: 1 / box.width, y: 1 / box.height)
            .translatedBy(x: -box.minX, y: -box.minY)
        unit.fill(
            path.applying(toUnit),
            with: .radialGradient(
                Gradient(stops: stops),
                center: CGPoint(x: center.x, y: center.y),
                startRadius: 0,
                endRadius: radius
            )
        )
    }

    /// The back (upper) half of an ellipse, closed along its long axis.
    private static func halfEllipse(center: CGPoint, rx: Double, ry: Double) -> Path {
        var half = Path()
        half.addArc(center: .zero, radius: 1, startAngle: .degrees(180), endAngle: .degrees(360), clockwise: false)
        half.closeSubpath()
        return half.applying(CGAffineTransform(translationX: center.x, y: center.y).scaledBy(x: rx, y: ry))
    }

    private static func drawFace(_ m: CompanionPetMotion, in ctx: GraphicsContext) {
        let lift = m.eyeLift
        var eyes = Path()
        switch m.eyes {
        case .chevron:
            eyes.move(to: CGPoint(x: 20.5, y: 37.5 + lift))
            eyes.addLine(to: CGPoint(x: 25, y: 40.5 + lift))
            eyes.addLine(to: CGPoint(x: 20.5, y: 43.5 + lift))
        case .blink:
            eyes.move(to: CGPoint(x: 20.5, y: 40.5))
            eyes.addLine(to: CGPoint(x: 25.5, y: 40.5))
        case .closed:
            eyes.move(to: CGPoint(x: 20.5, y: 41))
            eyes.addQuadCurve(to: CGPoint(x: 25.5, y: 41), control: CGPoint(x: 23, y: 43))
        case .cross:
            eyes.move(to: CGPoint(x: 20.8, y: 38))
            eyes.addLine(to: CGPoint(x: 25, y: 42.5))
            eyes.move(to: CGPoint(x: 25, y: 38))
            eyes.addLine(to: CGPoint(x: 20.8, y: 42.5))
        case .happy:
            eyes.move(to: CGPoint(x: 20.5, y: 42))
            eyes.addLine(to: CGPoint(x: 23, y: 38.8))
            eyes.addLine(to: CGPoint(x: 25.5, y: 42))
        }
        ctx.stroke(eyes, with: .color(ink), style: face)

        if m.cursorVisible {
            var cursor = Path()
            cursor.move(to: CGPoint(x: 28, y: 44.5))
            cursor.addLine(to: CGPoint(x: 34.5, y: 44.5))
            ctx.stroke(cursor, with: .color(ink), style: face)
        }
    }

    private static func drawSteam(_ m: CompanionPetMotion, time: Double, in ctx: GraphicsContext) {
        guard m.steamOpacity > 0 else { return }
        for index in 0..<3 {
            let x0 = [22.0, 29.0, 36.0][index]
            let phase = CompanionPetMotion.fraction(time * m.steamRate + Double(index) / 3)
            let y0 = 20 - phase * 14
            let sway = sin(time * 2.1 + Double(index) * 1.7) * 1.4
            let x = x0 + sway
            var wisp = Path()
            wisp.move(to: CGPoint(x: x, y: y0))
            wisp.addCurve(
                to: CGPoint(x: x, y: y0 - 8.5),
                control1: CGPoint(x: x - 3, y: y0 - 3),
                control2: CGPoint(x: x + 3, y: y0 - 5.5)
            )
            let alpha = sin(.pi * phase) * m.steamOpacity * 0.9
            let shading: GraphicsContext.Shading = m.steamMuted
                ? .color(mutedSteam.opacity(alpha))
                : .linearGradient(
                    Gradient(stops: [
                        .init(color: steamBase.opacity(alpha), location: 0),
                        .init(color: steamMid.opacity(alpha), location: 0.5),
                        .init(color: steamTop.opacity(alpha * 0.75), location: 1),
                    ]),
                    startPoint: CGPoint(x: x, y: y0), endPoint: CGPoint(x: x, y: y0 - 8.5)
                )
            ctx.stroke(wisp, with: shading, style: StrokeStyle(lineWidth: 2.3, lineCap: .round))
        }
    }

    /// Little code glyphs popping out of the cursor while the agent writes.
    private static func drawSparks(time: Double, in ctx: GraphicsContext) {
        for (index, glyph) in ["{", ";", "}"].enumerated() {
            let q = CompanionPetMotion.fraction(time * 1.4 + Double(index) / 3)
            let text = Text(glyph)
                .font(MokunType.glyph(5.5, weight: .heavy, design: .monospaced))
                .foregroundStyle(spark.opacity(1 - q))
            ctx.draw(text, at: CGPoint(x: 37 + q * 9, y: 43 - q * 11))
        }
    }

    private static func drawBubble(_ m: CompanionPetMotion, in ctx: GraphicsContext) {
        let p = m.bubblePhase
        switch m.bubble {
        case .none:
            return
        case .dots:
            ctx.fill(Path(ellipseIn: CGRect(x: 40, y: 18.5, width: 2.4, height: 2.4)), with: .color(cream))
            ctx.stroke(Path(ellipseIn: CGRect(x: 40, y: 18.5, width: 2.4, height: 2.4)), with: .color(outline), lineWidth: 1)
            let cloud = Path(roundedRect: CGRect(x: 41, y: 5, width: 20, height: 11), cornerRadius: 5.5)
            ctx.fill(cloud, with: .color(cream))
            ctx.stroke(cloud, with: .color(outline), lineWidth: 1.2)
            for index in 0..<3 {
                let bounce = max(0, sin(2 * .pi * (p - Double(index) * 0.18))) * 1.6
                let x = 45.5 + Double(index) * 5.5
                ctx.fill(Path(ellipseIn: CGRect(x: x - 1.6, y: 9 - bounce, width: 3.2, height: 3.2)), with: .color(ink.opacity(MokunOpacity.strong)))
            }
        case .question:
            let pulse = 1 + 0.07 * sin(2 * .pi * p)
            var bubble = ctx
            bubble.translateBy(x: 50, y: 10)
            bubble.scaleBy(x: pulse, y: pulse)
            let shape = Path(roundedRect: CGRect(x: -8, y: -7, width: 16, height: 14), cornerRadius: 7)
            bubble.fill(shape, with: .color(.white))
            bubble.stroke(shape, with: .color(outline), lineWidth: 1.3)
            bubble.draw(
                Text("?").font(MokunType.glyph(10, weight: .black, design: .rounded)).foregroundStyle(heart),
                at: .zero
            )
        case .zzz:
            for index in 0..<3 {
                let q = CompanionPetMotion.fraction(p + Double(index) / 3)
                let text = Text("z")
                    .font(MokunType.glyph(5 + q * 4, weight: .bold, design: .rounded))
                    .foregroundStyle(outline.opacity(sin(.pi * q)))
                ctx.draw(text, at: CGPoint(x: 42 + q * 11, y: 21 - q * 17))
            }
        case .heart:
            let rise = 1 - pow(1 - p, 3)
            let pop = p < 0.15 ? p / 0.15 * 1.25 : max(1, 1.25 - (p - 0.15) * 2)
            let alpha = p > 0.75 ? (1 - p) / 0.25 : 1
            ctx.fill(heartPath(center: CGPoint(x: 46 + rise * 3, y: 21 - rise * 16), size: 9 * pop), with: .color(heart.opacity(alpha)))
        case .sweat:
            var dropPath = Path()
            let y = 30 + p * 6
            dropPath.move(to: CGPoint(x: 7.5, y: y - 3.5))
            dropPath.addQuadCurve(to: CGPoint(x: 7.5, y: y + 2), control: CGPoint(x: 4.5, y: y + 1))
            dropPath.addQuadCurve(to: CGPoint(x: 7.5, y: y - 3.5), control: CGPoint(x: 10.5, y: y + 1))
            ctx.fill(dropPath, with: .color(drop.opacity(1 - p * 0.7)))
        }
    }

    private static func drawPatHearts(progress: Double, in ctx: GraphicsContext) {
        for (index, angle) in [-125.0, -90.0, -55.0].enumerated() {
            let radians = angle * .pi / 180
            let distance = 5 + 15 * progress + Double(index % 2) * 2
            let center = CGPoint(x: 29 + cos(radians) * distance, y: 20 + sin(radians) * distance)
            ctx.fill(heartPath(center: center, size: 5.5), with: .color(heart.opacity(1 - progress)))
        }
    }

    static func heartPath(center c: CGPoint, size s: Double) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: c.x, y: c.y + 0.4 * s))
        path.addCurve(
            to: CGPoint(x: c.x - 0.5 * s, y: c.y - 0.1 * s),
            control1: CGPoint(x: c.x - 0.2 * s, y: c.y + 0.2 * s),
            control2: CGPoint(x: c.x - 0.5 * s, y: c.y + 0.1 * s)
        )
        path.addCurve(
            to: CGPoint(x: c.x, y: c.y - 0.25 * s),
            control1: CGPoint(x: c.x - 0.5 * s, y: c.y - 0.45 * s),
            control2: CGPoint(x: c.x - 0.05 * s, y: c.y - 0.45 * s)
        )
        path.addCurve(
            to: CGPoint(x: c.x + 0.5 * s, y: c.y - 0.1 * s),
            control1: CGPoint(x: c.x + 0.05 * s, y: c.y - 0.45 * s),
            control2: CGPoint(x: c.x + 0.5 * s, y: c.y - 0.45 * s)
        )
        path.addCurve(
            to: CGPoint(x: c.x, y: c.y + 0.4 * s),
            control1: CGPoint(x: c.x + 0.5 * s, y: c.y + 0.1 * s),
            control2: CGPoint(x: c.x + 0.2 * s, y: c.y + 0.2 * s)
        )
        path.closeSubpath()
        return path
    }
}

#Preview("Desk pet moods") {
    HStack(spacing: 16) {
        ForEach(["idle", "thinking", "working", "writing", "waiting", "failed"], id: \.self) { mood in
            VStack {
                CompanionPetView(mood: CompanionPetMood(wire: mood), size: 72)
                Text(mood).font(.caption)
            }
        }
    }
    .padding(24)
}
