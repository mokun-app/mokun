import SwiftUI

/// Paints one frame of the drawing desk: the drifting blueprint grid, the
/// floating sheet with its depth layers (guides, sketch, code panel) and the
/// dimension marks. Everything is one
/// `Canvas`; the clock lives in the caller.
struct DesignGeneratingCanvas: View {
    let time: TimeInterval
    let seed: Int
    let build: Double?
    /// False paints the finished sketch at rest: no float, sheen or blink.
    let animated: Bool
    var fileName = ""
    var flow: DesignGeneratingSourceFlow?
    var kind = DesignGeneratingSketch.PageKind.unknown

    @Environment(\.colorScheme) private var colorScheme

    /// How far each layer follows the sheet's depth shift.
    private enum Depth {
        static let grid: CGFloat = -0.6
        static let guides: CGFloat = 0.6
        static let items: CGFloat = 1
        static let ribbon: CGFloat = 1.5
    }

    var body: some View {
        Canvas { context, size in
            let rect = DesignGeneratingSketch.sheetRect(in: size)
            let frame = DesignGeneratingSketch.frame(at: time, seed: seed, aspect: rect.width / max(rect.height, 1), build: build, kind: kind)
            let motion = animated ? DesignGeneratingSketch.float(at: time) : DesignGeneratingSketch.float(at: 0)
            Self.paintGrid(in: context, size: size, time: animated ? time : 0, parallax: animated ? motion.parallax : .zero)
            var sheet = context
            let center = CGPoint(x: rect.midX, y: rect.midY)
            if animated {
                sheet.translateBy(x: center.x + motion.offset.width, y: center.y + motion.offset.height)
                sheet.rotate(by: .radians(motion.angle))
                sheet.translateBy(x: -center.x, y: -center.y)
            }
            let shift = animated ? motion.parallax : .zero
            func layer(_ depth: CGFloat) -> GraphicsContext {
                var layer = sheet
                layer.translateBy(x: shift.dx * depth, y: shift.dy * depth)
                return layer
            }
            Self.paintSheet(in: sheet, rect: rect)
            Self.paintGuides(in: layer(Depth.guides), guides: frame.guides, sheet: rect, time: animated ? time : 0)
            let items = layer(Depth.items)
            for item in frame.items { paint(item, in: items, sheet: rect) }
            for mark in frame.dimensions where mark.alpha > 0.01 { Self.paint(mark, in: items, sheet: rect) }
            if let flow, !flow.isEmpty {
                DesignGeneratingSourceRibbon.paint(
                    in: layer(Depth.ribbon), rect: DesignGeneratingSourceRibbon.rect(in: rect), fileName: fileName,
                    frame: flow.frame(at: animated ? time : .greatestFiniteMagnitude), time: time, animated: animated
                )
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    // MARK: Backdrop

    /// The grid drifts diagonally by one major cell per cycle, so it never visibly restarts.
    private static func paintGrid(in context: GraphicsContext, size: CGSize, time: TimeInterval, parallax: CGVector) {
        let major = DesignBlueprintGrid.cell * CGFloat(DesignBlueprintGrid.majorEvery)
        let origin = CGPoint(
            x: (CGFloat(time * 1.2) + parallax.dx * Depth.grid).truncatingRemainder(dividingBy: major),
            y: (CGFloat(time * 0.7) + parallax.dy * Depth.grid).truncatingRemainder(dividingBy: major)
        )
        context.drawLayer { layer in
            DesignBlueprintGrid.drawLines(in: layer, size: size, origin: origin)
            layer.blendMode = .destinationIn
            let center = CGPoint(x: size.width / 2, y: size.height / 2)
            layer.fill(
                Path(CGRect(origin: .zero, size: size)),
                with: .radialGradient(
                    Gradient(colors: [.black, .black.opacity(MokunOpacity.tint)]), center: center,
                    startRadius: min(size.width, size.height) * 0.3, endRadius: max(size.width, size.height) * 0.62
                )
            )
        }
    }

    private static func paintSheet(in context: GraphicsContext, rect: CGRect) {
        let radius = MokunRadius.card
        context.fill(
            Path(roundedRect: rect.offsetBy(dx: 0, dy: 6), cornerRadius: radius, style: .continuous),
            with: .color(MokunTheme.ink.opacity(MokunOpacity.subtleFill))
        )
        let shape = Path(roundedRect: rect, cornerRadius: radius, style: .continuous)
        context.fill(shape, with: .color(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid)))
        context.stroke(shape, with: .color(MokunTheme.borderSoft), lineWidth: 1)
    }

    // MARK: Sketch

    private static func position(_ point: CGPoint, in sheet: CGRect) -> CGPoint {
        CGPoint(x: sheet.minX + point.x * sheet.width, y: sheet.minY + point.y * sheet.height)
    }

    private static func path(_ strokes: [[CGPoint]], in sheet: CGRect) -> Path {
        var path = Path()
        for stroke in strokes {
            guard let first = stroke.first else { continue }
            path.move(to: position(first, in: sheet))
            for point in stroke.dropFirst() { path.addLine(to: position(point, in: sheet)) }
        }
        return path
    }

    /// Dashed guides, drifting barely perceptibly.
    private static func paintGuides(in context: GraphicsContext, guides: [DesignGeneratingSketch.Frame.GuideMark], sheet: CGRect, time: TimeInterval) {
        let dash = StrokeStyle(lineWidth: 0.75, dash: [4, 5], dashPhase: CGFloat(-time * 1.5))
        for guide in guides where guide.alpha > 0.01 {
            var line = Path()
            if guide.axis == .vertical {
                let x = sheet.minX + guide.position * sheet.width
                line.move(to: CGPoint(x: x, y: sheet.minY))
                line.addLine(to: CGPoint(x: x, y: sheet.minY + sheet.height * guide.extent))
            } else {
                let y = sheet.minY + guide.position * sheet.height
                line.move(to: CGPoint(x: sheet.minX, y: y))
                line.addLine(to: CGPoint(x: sheet.minX + sheet.width * guide.extent, y: y))
            }
            context.stroke(line, with: .color(MokunTheme.inkMuted.opacity(0.4 * guide.alpha)), style: dash)
        }
    }

    private func paint(_ item: DesignGeneratingSketch.Frame.Item, in context: GraphicsContext, sheet: CGRect) {
        let outline = DesignGeneratingOutline.make(
            kind: item.kind, rect: item.rect, aspect: sheet.width / max(sheet.height, 1), pulse: CGFloat(item.pulse)
        )
        let fillPath = Self.path([outline.fill], in: sheet)
        let tint = item.fill * item.alpha
        switch item.tone {
        case .outline: break
        case .soft: context.fill(fillPath, with: .color(MokunTheme.borderSoft.opacity(0.8 * tint)))
        case .panel: context.fill(fillPath, with: .color(MokunTheme.ink.opacity(0.07 * tint)))
        case .accent: context.fill(fillPath, with: .color(MokunTheme.accent.opacity(tint)))
        }
        if animated, tint > 0.15 { paintSheen(item, tint: tint, fillPath: fillPath, in: context, sheet: sheet) }
        guard item.draw > 0 else { return }
        let ink = item.tone == .accent ? MokunTheme.accent : MokunTheme.inkSecondary
        let style = StrokeStyle(lineWidth: item.kind == .bar ? 1 : 1.25, lineCap: .round, lineJoin: .round)
        context.stroke(
            Self.path(outline.trimmed(to: CGFloat(item.draw)), in: sheet),
            with: .color(ink.opacity(0.8 * item.alpha)), style: style
        )
    }

    /// A light wash sliding over every fill: across a text bar quickly, across the whole sheet slowly.
    private func paintSheen(_ item: DesignGeneratingSketch.Frame.Item, tint: Double, fillPath: Path, in context: GraphicsContext, sheet: CGRect) {
        let lift = colorScheme == .dark ? 0.08 : 0.3
        let bounds = fillPath.boundingRect
        let isBar = item.kind == .bar
        let position = isBar ? item.shimmer : (time * 0.05).truncatingRemainder(dividingBy: 1) * 1.8 - 0.4
        let origin = isBar ? bounds.minX : sheet.minX
        let width = isBar ? bounds.width : sheet.width
        let half = isBar ? 0.25 : 0.14
        let at = { (share: Double) in CGPoint(x: origin + width * share, y: bounds.midY) }
        context.fill(
            fillPath,
            with: .linearGradient(
                Gradient(stops: [
                    .init(color: Color.white.opacity(0), location: 0),
                    .init(color: Color.white.opacity((isBar ? lift : lift * 0.6) * tint), location: 0.5),
                    .init(color: Color.white.opacity(0), location: 1)
                ]),
                startPoint: at(position - half), endPoint: at(position + half)
            )
        )
    }

    // MARK: Annotations

    private static func paint(_ mark: DesignGeneratingSketch.Frame.DimensionMark, in context: GraphicsContext, sheet: CGRect) {
        var layer = context
        layer.opacity = mark.alpha
        let from = position(mark.from, in: sheet)
        let to = position(mark.to, in: sheet)
        var line = Path()
        line.move(to: from)
        line.addLine(to: to)
        let direction = CGVector(dx: to.x - from.x, dy: to.y - from.y)
        let length = max(hypot(direction.dx, direction.dy), 1)
        let normal = CGVector(dx: -direction.dy / length * 4, dy: direction.dx / length * 4)
        let slash = CGVector(dx: direction.dx / length * 3, dy: direction.dy / length * 3)
        for end in [from, to] {
            line.move(to: CGPoint(x: end.x - normal.dx - slash.dx, y: end.y - normal.dy - slash.dy))
            line.addLine(to: CGPoint(x: end.x + normal.dx + slash.dx, y: end.y + normal.dy + slash.dy))
        }
        layer.stroke(line, with: .color(MokunTheme.inkSecondary.opacity(MokunOpacity.strong)), lineWidth: 0.75)
        let label = layer.resolve(Text(mark.label).font(MokunType.mono(MokunType.micro, weight: .medium)).foregroundStyle(MokunTheme.inkSecondary))
        let size = label.measure(in: CGSize(width: 200, height: 40))
        let middle = CGPoint(x: (from.x + to.x) / 2, y: (from.y + to.y) / 2)
        let plate = CGRect(x: middle.x - size.width / 2 - 4, y: middle.y - size.height / 2 - 1, width: size.width + 8, height: size.height + 2)
        layer.fill(Path(roundedRect: plate, cornerRadius: MokunRadius.thumbnail, style: .continuous), with: .color(MokunTheme.panelBackground))
        layer.draw(label, at: middle, anchor: .center)
    }
}
