import SwiftUI

/// The page source as the model streams it, painted on the drawing sheet
/// (inside `DesignGeneratingCanvas`, on the sheet's clock): the file name and
/// the characters typed so far, the last lines tinted with Mokun tokens, new
/// text typed out and the rows scrolling up as lines arrive, a caret after the
/// last character.
enum DesignGeneratingSourceRibbon {
    static let rowHeight: CGFloat = 15
    private static let headerHeight: CGFloat = 28
    private static let gutter: CGFloat = 38

    /// On the sheet's right third, or along its bottom when the sheet is narrow.
    static func rect(in sheet: CGRect) -> CGRect {
        let inset: CGFloat = 12
        if sheet.width >= 560 {
            let width = sheet.width * 0.34
            return CGRect(x: sheet.maxX - inset - width, y: sheet.minY + inset, width: width, height: sheet.height - inset * 2)
        }
        let height = sheet.height * 0.4
        return CGRect(x: sheet.minX + inset, y: sheet.maxY - inset - height, width: sheet.width - inset * 2, height: height)
    }

    static func paint(
        in context: GraphicsContext, rect: CGRect, fileName: String,
        frame: DesignGeneratingSourceFlow.Frame, time: TimeInterval, animated: Bool
    ) {
        var layer = context
        layer.opacity = frame.appear
        let shape = Path(roundedRect: rect, cornerRadius: MokunRadius.row, style: .continuous)
        layer.fill(shape, with: .color(MokunTheme.panelBackground.opacity(0.98)))
        layer.stroke(shape, with: .color(MokunTheme.borderSoft), lineWidth: 1)
        paintHeader(in: layer, rect: rect, fileName: fileName, typedChars: frame.typedChars)
        var code = layer
        let codeRect = CGRect(x: rect.minX, y: rect.minY + headerHeight, width: rect.width, height: rect.height - headerHeight)
        code.clip(to: Path(codeRect))
        let mono = MokunType.mono(MokunType.badge)
        let charWidth = code.resolve(Text(verbatim: "M").font(mono)).measure(in: CGSize(width: 40, height: 40)).width
        let bottom = rect.maxY - 8 - rowHeight / 2
        let textX = rect.minX + gutter + 8
        for row in frame.rows {
            let y = bottom - CGFloat(row.lift) * rowHeight
            guard y > codeRect.minY - rowHeight, y < rect.maxY + rowHeight else { continue }
            var line = code
            let fade = max(0, min(1, (y - codeRect.minY) / (rowHeight * 4)))
            line.opacity = row.alpha * fade * fade * (3 - 2 * fade)
            line.draw(
                line.resolve(Text(verbatim: "\(row.number)").font(MokunType.mono(MokunType.micro)).foregroundStyle(MokunTheme.inkMuted)),
                at: CGPoint(x: rect.minX + gutter, y: y), anchor: .trailing
            )
            line.draw(line.resolve(styled(row.tokens).font(mono)), at: CGPoint(x: textX, y: y), anchor: .leading)
        }
        if let caret = frame.caret {
            let blink = !animated || frame.isTyping || sin(time * 5.7) > 0
            let y = bottom - CGFloat(caret.lift) * rowHeight
            code.fill(
                Path(CGRect(x: textX + CGFloat(caret.column) * charWidth + 1, y: y - 6, width: 6, height: 12)),
                with: .color(MokunTheme.accent.opacity(blink ? 1 : 0.15))
            )
        }
    }

    private static func paintHeader(in layer: GraphicsContext, rect: CGRect, fileName: String, typedChars: Int) {
        let mono = MokunType.mono(MokunType.badge)
        layer.draw(
            layer.resolve(Text(verbatim: "</>").font(MokunType.mono(MokunType.badge, weight: .semibold)).foregroundStyle(MokunTheme.accent)),
            at: CGPoint(x: rect.minX + 10, y: rect.minY + headerHeight / 2), anchor: .leading
        )
        layer.draw(
            layer.resolve(Text(fileName).font(MokunType.mono(MokunType.badge, weight: .medium)).foregroundStyle(MokunTheme.ink)),
            at: CGPoint(x: rect.minX + 38, y: rect.minY + headerHeight / 2), anchor: .leading
        )
        layer.draw(
            layer.resolve(
                Text(ByteCountFormatter.string(fromByteCount: Int64(typedChars), countStyle: .file)).font(mono).foregroundStyle(MokunTheme.inkMuted)
            ),
            at: CGPoint(x: rect.maxX - 10, y: rect.minY + headerHeight / 2), anchor: .trailing
        )
        var rule = Path()
        rule.move(to: CGPoint(x: rect.minX, y: rect.minY + headerHeight))
        rule.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + headerHeight))
        layer.stroke(rule, with: .color(MokunTheme.borderSoft), lineWidth: 1)
    }

    private static func styled(_ tokens: [DesignGeneratingSourceTokens.Token]) -> Text {
        var source = AttributedString()
        for token in tokens {
            var run = AttributedString(token.text)
            run.foregroundColor = color(token.kind)
            source += run
        }
        return Text(source)
    }

    private static func color(_ kind: DesignGeneratingSourceTokens.Kind) -> Color {
        switch kind {
        case .tag: return MokunTheme.accent
        case .attribute, .text: return MokunTheme.inkSecondary
        case .string: return MokunTheme.ink
        case .punctuation: return MokunTheme.inkMuted
        }
    }
}
