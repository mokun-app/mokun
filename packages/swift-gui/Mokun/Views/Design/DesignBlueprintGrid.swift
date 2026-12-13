import SwiftUI

/// The faint blueprint grid around the start page's heading: hairlines every
/// `cell`, a stronger line every `majorEvery` cells. It frames the text, never
/// runs through it: a soft clearing sits under the heading and subtitle, and
/// the grid fades out downward. Ink at a few percent, so it follows light and
/// dark. Mirrors Tauri `DesignBlueprintGrid.tsx` (same metrics).
struct DesignBlueprintGrid: View {
    static let cell: CGFloat = 24
    static let majorEvery = 4
    static let minorOpacity = 0.07
    static let majorOpacity = 0.13
    /// The clearing under the heading + subtitle (top padding 40, heading ~42,
    /// subtitle ~20 — centered ~75 pt down), wide enough for the subtitle.
    static let clearing = CGSize(width: 720, height: 260)
    static let clearingCenterY: CGFloat = 75

    /// Distance from the grid's top edge to the heading's top padding; the grid
    /// may start higher (under the titlebar), the clearing moves down by this.
    var leadIn: CGFloat = 0

    /// The hairlines over `size`, with a major line through `origin` (and every
    /// `majorEvery` cells from it); moving `origin` by a major cell changes nothing.
    static func drawLines(in context: GraphicsContext, size: CGSize, origin: CGPoint) {
        let major = cell * CGFloat(majorEvery)
        var minorPath = Path()
        var majorPath = Path()
        var column = 0
        var x = origin.x - major
        while x <= size.width {
            var line = Path()
            line.move(to: CGPoint(x: x, y: 0))
            line.addLine(to: CGPoint(x: x, y: size.height))
            if column % majorEvery == 0 { majorPath.addPath(line) } else { minorPath.addPath(line) }
            x += cell
            column += 1
        }
        var row = 0
        var y = origin.y - major
        while y <= size.height {
            var line = Path()
            line.move(to: CGPoint(x: 0, y: y))
            line.addLine(to: CGPoint(x: size.width, y: y))
            if row % majorEvery == 0 { majorPath.addPath(line) } else { minorPath.addPath(line) }
            y += cell
            row += 1
        }
        context.stroke(minorPath, with: .color(MokunTheme.ink.opacity(minorOpacity)), lineWidth: 0.5)
        context.stroke(majorPath, with: .color(MokunTheme.ink.opacity(majorOpacity)), lineWidth: 0.75)
    }

    var body: some View {
        Canvas { context, size in
            // Centered on the page so the column of the heading sits on a major line.
            let originX = (size.width / 2).truncatingRemainder(dividingBy: Self.cell * CGFloat(Self.majorEvery))
            Self.drawLines(in: context, size: size, origin: CGPoint(x: originX, y: 0))
        }
        .mask {
            ZStack(alignment: .top) {
                LinearGradient(
                    stops: [
                        .init(color: .black, location: 0),
                        .init(color: .black.opacity(MokunOpacity.strong), location: 0.45),
                        .init(color: .clear, location: 1)
                    ],
                    startPoint: .top,
                    endPoint: .bottom
                )
                Ellipse()
                    .frame(width: Self.clearing.width, height: Self.clearing.height)
                    .offset(y: leadIn + Self.clearingCenterY - Self.clearing.height / 2)
                    .blur(radius: 48)
                    .blendMode(.destinationOut)
            }
            .compositingGroup()
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
