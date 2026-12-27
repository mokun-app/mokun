import MokunGUIKit
import SwiftUI
import UIKit

/// Block-level markdown renderer for the chat transcript — a practical subset
/// of the Mac app's `MarkdownRenderer` (headings, prose, bullet/numbered
/// lists, fenced code, blockquotes, horizontal rules, tables, images) with inline
/// bold/italic/`code`/links. Mermaid draws as a diagram; math/HTML degrade to code/plain. An answer
/// uses the surface's body face (`MarkdownVoice`: Palatino in Chat, the system sans in Code) and Palatino
/// headings; a thought sets `thought` and reads in the quiet system face, as on the Mac. Code uses a
/// monospaced face.
struct MarkdownView: View {
    let text: String
    var proseSize: CGFloat = 17
    var thought = false
    @Environment(\.proseFace) private var proseFace
    @State private var memo = MarkdownParseMemo()

    var body: some View {
        let blocks = memo.blocks(for: text)
        VStack(alignment: .leading, spacing: MokunType.proseBlockGap(proseSize: proseSize)) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                MarkdownBlockView(
                    block: block, proseSize: proseSize, voice: MarkdownVoice(face: proseFace, isThought: thought)
                ).equatable()
            }
        }
    }
}

/// One block. Equatable, so a streaming answer redraws only the block that changed.
private struct MarkdownBlockView: View, @MainActor Equatable {
    let block: MarkdownBlock
    let proseSize: CGFloat
    let voice: MarkdownVoice
    @Environment(\.dynamicTypeSize) private var typeSize

    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.block == rhs.block && lhs.proseSize == rhs.proseSize && lhs.voice == rhs.voice
    }

    /// A thought is quieter than an answer.
    private var textInk: Color { voice.isThought ? CompanionTheme.railInk : CompanionTheme.ink }

    private var bodySize: CGFloat { voice.bodySize(proseSize: proseSize) }

    /// The face of this block's words: the surface's body face for an answer, the system face for a thought.
    private func face(_ size: CGFloat, weight: Font.Weight = .regular, italic: Bool = false) -> CompanionFont {
        voice.bodyFont(size, weight: weight, italic: italic)
    }

    /// A heading keeps the serif on every surface; only a thought sets it in the system face.
    private func headingFace(_ size: CGFloat) -> CompanionFont {
        voice.isThought ? CompanionTheme.chrome(size, weight: .semibold) : CompanionTheme.prose(size, weight: .semibold)
    }

    var body: some View {
        switch block {
        case .heading(let level, let text):
            Text(MarkdownInline.render(text, base: proseSize, typeSize: typeSize))
                .companionFont(headingFace(headingSize(level)))
                .foregroundStyle(textInk)
                .padding(.top, level <= 2 ? 4 : 0)

        case .prose(let text):
            Text(MarkdownInline.render(text, base: bodySize, typeSize: typeSize))
                .companionFont(face(bodySize))
                .foregroundStyle(textInk)
                .lineSpacing(MokunType.proseLineSpacing(proseSize: bodySize))
                .textSelection(.enabled)

        case .list(let items):
            VStack(alignment: .leading, spacing: MokunType.proseListItemGap(proseSize: proseSize)) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    listRow(item)
                }
            }

        case .code(let lang, let code):
            CodeBlock(language: lang, code: code, proseSize: proseSize)

        case .mermaid(let code):
            MermaidBlock(code: code, proseSize: proseSize)

        case .math(let latex):
            WebRenderBlock(latex: latex)

        case .blockquote(let text):
            HStack(spacing: CompanionSpace.s8) {
                Rectangle()
                    .fill(CompanionTheme.border)
                    .frame(width: 3)
                Text(MarkdownInline.render(text, base: bodySize, typeSize: typeSize))
                    .companionFont(face(bodySize, italic: true))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .lineSpacing(MokunType.proseLineSpacing(proseSize: bodySize))
            }
            .fixedSize(horizontal: false, vertical: true)

        case .rule:
            Rectangle()
                .fill(CompanionTheme.borderSoft)
                .frame(height: 1)

        case .table(let headers, let rows):
            MarkdownTable(headers: headers, rows: rows, proseSize: proseSize)

        case .image(let alt, let url):
            MarkdownImageBlock(alt: alt, url: url, proseSize: proseSize)
        }
    }

    private func listRow(_ item: MarkdownListItem) -> some View {
        let marker = item.number.map { "\($0)." } ?? (item.depth == 0 ? "•" : "◦")
        return HStack(alignment: .top, spacing: CompanionSpace.s8) {
            Text(marker)
                .companionFont(face(bodySize))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .frame(minWidth: 16, alignment: .trailing)
            Text(MarkdownInline.render(item.text, base: bodySize, typeSize: typeSize))
                .companionFont(face(bodySize))
                .foregroundStyle(textInk)
                .lineSpacing(MokunType.proseLineSpacing(proseSize: bodySize))
                .frame(maxWidth: .infinity, alignment: .leading)
                .textSelection(.enabled)
        }
        .padding(.leading, CGFloat(item.depth) * proseSize * 1.4)
    }

    private func headingSize(_ level: Int) -> CGFloat {
        switch level {
        case 1: return proseSize + 7
        case 2: return proseSize + 4
        case 3: return proseSize + 2
        default: return proseSize + 1
        }
    }
}

struct CodeBlock: View {
    let language: String
    let code: String
    var proseSize: CGFloat = 17
    /// Inside another frame (a diagram block): no border, background or corner of its own.
    var embedded = false
    @State private var copied = false

    var body: some View {
        if embedded {
            source
        } else {
            source
                .background(CompanionTheme.chromeFill, in: RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous)
                        .stroke(CompanionTheme.borderSoft, lineWidth: 1)
                )
        }
    }

    private var source: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            if !embedded {
                header
            }
            ScrollView(.horizontal, showsIndicators: false) {
                Text(code)
                    .companionFont(MokunType.mono(MokunType.proseMatchedMonoSize(Double(proseSize))))
                    .foregroundStyle(CompanionTheme.ink)
                    .padding(CompanionSpace.s12)
                    .textSelection(.enabled)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The language and the copy control. A diagram's source has its own toolbar, so only a plain block carries this.
    private var header: some View {
        HStack(spacing: CompanionSpace.s0) {
            Text(language)
                .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .medium))
                .foregroundStyle(CompanionTheme.inkMuted)
            Spacer(minLength: 0)
            Button(action: copy) {
                Image(systemName: copied ? "checkmark" : "doc.on.doc")
                    .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .medium))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .frame(width: MermaidIconButton.hitTarget, height: 28)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text(String(localized: "Copy code")))
        }
        .padding(.leading, CompanionSpace.s12)
        .padding(.top, CompanionSpace.s4)
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(1.5))
            copied = false
        }
    }

    private func copy() {
        UIPasteboard.general.string = code
        Haptics.tap()
        copied = true
    }
}

/// A markdown table on the phone: every row shares one width per column (`MarkdownTableLayout`,
/// narrow bounds). It fits the chat first, wrapping long cells down to their longest word; only a
/// table that cannot fit even then scrolls sideways, under a fade that shows there is more.
private struct MarkdownTable: View {
    let headers: [String]
    let rows: [[String]]
    let proseSize: CGFloat
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var containerWidth: CGFloat = 0
    @State private var measured = TableLayoutMemo()

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: CompanionRadius.row, style: .continuous) }

    var body: some View {
        let layout = measured.layout(headers: headers, rows: rows, typeSize: typeSize)
        let fitted = layout.fittedWidths(for: containerWidth)
        let scrolls = fitted == nil && containerWidth > 0
        let widths = fitted ?? layout.naturalWidths
        Group {
            if scrolls {
                ScrollView(.horizontal, showsIndicators: false) {
                    grid(layout: layout, widths: widths)
                }
                .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
                .overlay(alignment: .trailing) { scrollFade }
            } else {
                grid(layout: layout, widths: widths)
            }
        }
        .background(CompanionTheme.panelBackground)
        .clipShape(shape)
        .overlay(shape.stroke(CompanionTheme.borderSoft, lineWidth: 1))
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { containerWidth = $0 }
    }

    private func grid(layout: MarkdownTableLayout, widths: [CGFloat]) -> some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            row(headers, layout: layout, widths: widths, isHeader: true)
                .background(CompanionTheme.panelMuted)
            Rectangle().fill(CompanionTheme.border).frame(height: 1)
            ForEach(Array(rows.enumerated()), id: \.offset) { index, cells in
                row(cells, layout: layout, widths: widths, isHeader: false)
                    .background(index % 2 == 1 ? CompanionTheme.chromeFill.opacity(CompanionOpacity.dimmed) : Color.clear)
                if index < rows.count - 1 {
                    Rectangle().fill(CompanionTheme.borderSoft).frame(height: 1)
                }
            }
        }
        .frame(width: widths.reduce(0, +), alignment: .leading)
    }

    private func row(_ cells: [String], layout: MarkdownTableLayout, widths: [CGFloat], isHeader: Bool) -> some View {
        HStack(alignment: .top, spacing: CompanionSpace.s0) {
            ForEach(0..<layout.colCount, id: \.self) { column in
                cell(column < cells.count ? cells[column] : "", isHeader: isHeader)
                    .frame(width: widths.indices.contains(column) ? widths[column] : nil, alignment: .topLeading)
            }
        }
    }

    private func cell(_ text: String, isHeader: Bool) -> some View {
        Text(MarkdownInline.render(text, base: proseSize - 1, typeSize: typeSize))
            .companionFont(isHeader
                ? CompanionTheme.chrome(CompanionType.label, weight: .semibold)
                : CompanionTheme.chrome(CompanionType.label))
            .foregroundStyle(isHeader ? CompanionTheme.inkSecondary : CompanionTheme.ink)
            .lineSpacing(2)
            .fixedSize(horizontal: false, vertical: true)
            .textSelection(.enabled)
            .padding(.horizontal, CompanionSpace.s12)
            .padding(.vertical, CompanionSpace.s8)
            .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private var scrollFade: some View {
        LinearGradient(
            colors: [CompanionTheme.panelBackground.opacity(0), CompanionTheme.panelBackground],
            startPoint: .leading, endPoint: .trailing)
            .frame(width: CompanionSpace.s24)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// The measured layout of one table, kept until its cells or the text size change: measuring
/// every cell is the expensive part of a table's body.
@MainActor
private final class TableLayoutMemo {
    private var key: [[String]] = []
    private var typeSize: DynamicTypeSize?
    private var cached: MarkdownTableLayout?

    func layout(headers: [String], rows: [[String]], typeSize: DynamicTypeSize) -> MarkdownTableLayout {
        let next = [headers] + rows
        if let cached, key == next, self.typeSize == typeSize { return cached }
        let font = CompanionTheme.chrome(CompanionType.label, weight: .semibold).uiFont(at: typeSize)
        let layout = MarkdownTableLayout(
            headers: headers, rows: rows, fontSize: CompanionType.label, bounds: .narrow,
            measure: { ($0 as NSString).size(withAttributes: [.font: font]).width.rounded(.up) })
        key = next
        self.typeSize = typeSize
        cached = layout
        return layout
    }
}

// MARK: - Inline

enum MarkdownInline {
    /// Inline bold/italic/code/links. Falls back to plain text on parse errors.
    /// Inline `code` is mono at `inlineCodeScale` of the prose size on a soft pill, in ink (links keep the accent).
    static func render(_ text: String, base: CGFloat, typeSize: DynamicTypeSize) -> AttributedString {
        guard var attributed = try? AttributedString(
            markdown: text,
            options: .init(
                allowsExtendedAttributes: true,
                interpretedSyntax: .inlineOnlyPreservingWhitespace
            )
        ) else {
            return AttributedString(text)
        }
        attributed = withoutDeadLinks(attributed)
        let monoSize = MokunType.inlineCodeSize(proseSize: base)
        // No padding characters around the span: selectable text would copy them into a terminal.
        for run in attributed.runs {
            if run.link != nil, isCitationNumber(String(attributed[run.range].characters)) {
                // A citation (`CitationMarkers`): a small raised accent number that opens its source.
                attributed[run.range].font = CompanionTheme.chrome(base * citationScale, weight: .semibold)
                    .font(at: typeSize)
                attributed[run.range].foregroundColor = CompanionTheme.accent
                attributed[run.range].baselineOffset = base * citationRaise
            } else if run.inlinePresentationIntent?.contains(.code) == true {
                attributed[run.range].font = MokunType.mono(monoSize).font(at: typeSize)
                attributed[run.range].foregroundColor = CompanionTheme.ink
                attributed[run.range].backgroundColor = CompanionTheme.inlineCodeFill
            }
        }
        return attributed
    }

    /// A link the phone cannot open reads as its words; a source number keeps its brackets.
    private static func withoutDeadLinks(_ source: AttributedString) -> AttributedString {
        var result = AttributedString()
        for (link, range) in source.runs[\.link] {
            var piece = AttributedString(source[range])
            if let link {
                let label = String(piece.characters)
                let isNumber = isCitationNumber(label)
                if !AppOpenURLRoute.opensOnPhone(link, isSourceNumber: isNumber) {
                    piece.link = nil
                    if isNumber {
                        piece = AttributedString("[\(label)]", attributes: piece.runs.first?.attributes ?? .init())
                    }
                }
            }
            result.append(piece)
        }
        return result
    }

    /// Citation numbers sit a little smaller and raised, like a footnote. @provenance design
    private static let citationScale: CGFloat = 0.72
    private static let citationRaise: CGFloat = 0.32

    private static func isCitationNumber(_ text: String) -> Bool {
        !text.isEmpty && text.count <= 2 && text.allSatisfy(\.isNumber)
    }
}
