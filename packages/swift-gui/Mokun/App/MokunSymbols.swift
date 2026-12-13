import SwiftUI

/// Shared symbol names so Skills vs Tools vs MCP stay visually distinct app-wide.
///
/// Convention:
/// - **Skills** = instruction playbooks / SKILL.md packs → closed book (SF Symbol)
/// - **Tools** = executable capabilities the model can call → wrench (SF Symbol)
/// - **MCP** = Model Context Protocol integrations → vector logomark (drawn, not an asset)
enum MokunSymbol {
    /// Agent skills / skill packs / skill output.
    static let skill = "text.book.closed"
    /// Built-in / chat tool groups (file, web, shell, etc.).
    static let tools = "wrench.and.screwdriver"
    /// MCP logomark — rendered by `McpLogomark`, not `Image(systemName:)`.
    static let mcp = "mcp-logo"
    /// Incognito chat — SF Symbols has no ghost; the bundled Phosphor `ghost` glyph.
    static let incognito = "mokun-ghost"
    static let incognitoPhosphorScalar: UInt32 = 0xE62A
    /// Edit / rename / write — SF Symbols' pencil strokes are too fine next to
    /// the chrome, so every pencil goes through the bundled Phosphor `pencil`.
    static let edit = "mokun-pencil"
    static let editPhosphorScalar: UInt32 = 0xE3AE

    /// Sub-agents — SF Symbols has no robot; the bundled Phosphor `robot` glyph.
    static let robot = "mokun-robot"
    static let robotPhosphorScalar: UInt32 = 0xE762

    /// The Phosphor glyph standing in for a Mokun-only symbol name.
    static func phosphorScalar(_ name: String) -> UInt32? {
        switch name {
        case incognito: return incognitoPhosphorScalar
        case robot: return robotPhosphorScalar
        // The write-step symbol of the presentation plane (`presentationSymbolName`).
        case edit, "pencil.line": return editPhosphorScalar
        default: return nil
        }
    }

    static func usesMcpLogomark(_ name: String) -> Bool {
        name == mcp
    }

    /// Legacy name kept so call sites that checked the asset catalog still compile.
    static func usesAssetCatalog(_ name: String) -> Bool {
        usesMcpLogomark(name)
    }
}

/// Official MCP connector mark as stroked paths.
///
/// Drawn in-process so toolbar `Button` labels and sidebar rows tint it with
/// `.foregroundStyle` the same way SF Symbols do.
struct McpLogomark: View {
    var pointSize: CGFloat
    /// Stroke weight relative to the 180-unit design canvas.
    var designStroke: CGFloat = 12
    /// Paths sit inset in the official viewBox; bump so optical size matches
    /// neighboring SF Symbols at the same point size.
    var opticalScale: CGFloat = 1.24

    var body: some View {
        let side = pointSize * opticalScale
        McpLogoShape()
            .stroke(
                style: StrokeStyle(
                    lineWidth: max(1.25, side * (designStroke / 180)),
                    lineCap: .round,
                    lineJoin: .round
                )
            )
            .frame(width: side, height: side)
            .accessibilityLabel("MCP")
    }
}

/// Official MCP SVG paths on a `0…180` design canvas.
private struct McpLogoShape: Shape {
    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width, rect.height) / 180
        let origin = CGPoint(
            x: rect.midX - 90 * scale,
            y: rect.midY - 90 * scale
        )
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: origin.x + x * scale, y: origin.y + y * scale)
        }

        var path = Path()

        path.move(to: pt(23.5996, 85.2532))
        path.addLine(to: pt(86.2021, 22.6507))
        path.addCurve(to: pt(117.503, 22.6507), control1: pt(94.8457, 14.0071), control2: pt(108.86, 14.0071))
        path.addCurve(to: pt(117.503, 53.9519), control1: pt(126.147, 31.2942), control2: pt(126.147, 45.3083))
        path.addLine(to: pt(70.2254, 101.23))

        path.move(to: pt(70.8789, 100.578))
        path.addLine(to: pt(117.504, 53.952))
        path.addCurve(to: pt(148.806, 53.952), control1: pt(126.148, 45.3083), control2: pt(140.163, 45.3083))
        path.addLine(to: pt(149.132, 54.278))
        path.addCurve(to: pt(149.132, 85.5792), control1: pt(157.776, 62.9216), control2: pt(157.776, 76.9357))
        path.addLine(to: pt(92.5139, 142.198))
        path.addCurve(to: pt(92.5139, 152.631), control1: pt(89.6327, 145.079), control2: pt(89.6327, 149.75))
        path.addLine(to: pt(104.14, 164.257))

        path.move(to: pt(101.853, 38.3013))
        path.addLine(to: pt(55.553, 84.6011))
        path.addCurve(to: pt(55.553, 115.902), control1: pt(46.9094, 93.2447), control2: pt(46.9094, 107.258))
        path.addCurve(to: pt(86.8543, 115.902), control1: pt(64.1966, 124.546), control2: pt(78.2106, 124.546))
        path.addLine(to: pt(133.154, 69.6025))

        return path
    }
}

/// Drop-in for `Image(systemName:)` that also draws the MCP logomark.
struct MokunSymbolImage: View {
    let name: String
    var pointSize: CGFloat
    var weight: Font.Weight = .medium
    /// Optional override for MCP optical scale.
    var opticalScale: CGFloat?

    init(
        name: String,
        pointSize: CGFloat,
        weight: Font.Weight = .medium,
        opticalScale: CGFloat? = nil
    ) {
        self.name = name
        self.pointSize = pointSize
        self.weight = weight
        self.opticalScale = opticalScale
    }

    var body: some View {
        if MokunSymbol.usesMcpLogomark(name) {
            McpLogomark(pointSize: pointSize, opticalScale: opticalScale ?? 1.24)
                .accessibilityHidden(true)
        } else if let scalar = MokunSymbol.phosphorScalar(name) {
            // Phosphor fills its em box; scale to sit level with SF Symbols.
            let glyph = PhosphorGlyph(scalar: scalar, size: pointSize * (opticalScale ?? 1.2))
            if name == MokunSymbol.incognito {
                glyph.accessibilityLabel("Incognito")
            } else {
                glyph.accessibilityHidden(true)
            }
        } else {
            Image(systemName: name)
                .font(MokunType.glyph(pointSize, weight: weight))
                .accessibilityHidden(true)
        }
    }
}

extension Label where Title == Text, Icon == MokunSymbolImage {
    /// `Label(_:systemImage:)` for names `MokunSymbolImage` draws itself (menu rows).
    @MainActor
    init(_ titleKey: LocalizedStringKey, mokunSymbol name: String, pointSize: CGFloat = MokunIconSize.control) {
        self.init {
            Text(titleKey)
        } icon: {
            MokunSymbolImage(name: name, pointSize: pointSize, weight: .medium)
        }
    }
}
