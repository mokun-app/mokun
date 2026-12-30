// Chat/MarkdownCodeBlock.swift
// Fenced code block chrome (language caption, highlighted mono body, hover
// copy chip). Chat answers scroll long lines sideways; question / consent
// surfaces set `markdownWrapsCodeBlocks` so every character is visible.

import AppKit
import SwiftUI

private struct MarkdownWrapsCodeBlocksKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// Consent / question surfaces: code blocks wrap instead of scrolling
    /// sideways, so every character the user approves is on screen.
    var markdownWrapsCodeBlocks: Bool {
        get { self[MarkdownWrapsCodeBlocksKey.self] }
        set { self[MarkdownWrapsCodeBlocksKey.self] = newValue }
    }
}

extension View {
    func markdownWrapsCodeBlocks(_ active: Bool = true) -> some View {
        environment(\.markdownWrapsCodeBlocks, active)
    }
}

// MARK: - Code Block (with copy button)

private struct CodeBlockPadding: ViewModifier {
    let hasLanguage: Bool

    func body(content: Content) -> some View {
        content
            .padding(.horizontal, 10)
            .padding(.vertical, hasLanguage ? 5 : 8)
            .padding(.bottom, 2)
    }
}

struct CodeBlock: View {
    let language: String
    let code: String
    var showsInlinePreview: Bool = true
    /// Sits inside another block's frame: no background, border or copy chip of its own.
    var embedded: Bool = false
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.markdownWrapsCodeBlocks) private var wrapsLines
    @Environment(\.transcriptFindNeedle) private var findNeedle
    @State private var isHovering = false
    @State private var showCopied = false
    @State private var highlight: HighlightedCode? = nil

    private var highlightKey: String {
        "\(trimmedCode)|\(language)|\(codeFontSize)|\(colorScheme == .dark)"
    }

    private var highlighted: AttributedString? { highlight?.text(for: highlightKey) }

    private var trimmedCode: String {
        code.trimmingCharacters(in: .init(charactersIn: "\n"))
    }

    private var codeFontSize: CGFloat { MokunType.proseMatchedMonoSize(fontSize) }

    @ViewBuilder
    private var codeText: some View {
        Group {
            if let hl = highlighted {
                Text(TranscriptFindHighlight.marked(hl, needle: findNeedle))
            } else {
                TranscriptFindHighlight.text(trimmedCode, needle: findNeedle)
                    .font(MokunType.mono(codeFontSize))
                    .foregroundStyle(MokunTheme.ink)
            }
        }
        .textSelection(.enabled)
    }

    private var wrappedAttributed: NSAttributedString {
        if let hl = highlighted, let ns = try? NSAttributedString(TranscriptFindHighlight.marked(hl, needle: findNeedle), including: \.appKit) {
            return ns
        }
        return NSAttributedString(string: trimmedCode, attributes: [
            .font: NSFont.monospacedSystemFont(ofSize: codeFontSize, weight: .regular),
            .foregroundColor: MokunTheme.editorText
        ])
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !language.isEmpty {
                Text(language.lowercased())
                    .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.badge, max: MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .padding(.horizontal, 10)
                    .padding(.top, 8)
                    .padding(.bottom, 4)
            }
            if wrapsLines {
                // Not `Text`: SwiftUI breaks after hyphens (`--` / `quiet`).
                WrappedCodeText(attributed: wrappedAttributed)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .modifier(CodeBlockPadding(hasLanguage: !language.isEmpty))
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    codeText
                        .fixedSize(horizontal: true, vertical: false)
                        .modifier(CodeBlockPadding(hasLanguage: !language.isEmpty))
                }
            }
        }
        .task(id: highlightKey) {
            let key = highlightKey
            let result = await SyntaxHighlighter.highlightOffMain(
                code: trimmedCode,
                language: language,
                fontSize: codeFontSize,
                colorScheme: colorScheme
            )
            guard !Task.isCancelled else { return }
            highlight = result.map { HighlightedCode(key: key, text: $0) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(embedded ? Color.clear : MokunTheme.panelBackground)
        .overlay(alignment: .topTrailing) {
            if isHovering, !embedded {
                Button {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(trimmedCode, forType: .string)
                    showCopied = true
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: showCopied ? "checkmark" : "doc.on.doc")
                            .font(MokunType.glyph(MokunIconSize.tiny, weight: .medium))
                            .accessibilityHidden(true)
                        if showCopied {
                            Text("Copied!")
                                .font(MokunType.chrome(MokunType.badge, weight: .medium))
                                .transition(.opacity)
                        }
                    }
                    .foregroundStyle(showCopied ? MokunTheme.success : MokunTheme.inkMuted)
                    .mokunSwap(on: showCopied)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 4)
                    .background(MokunTheme.panelMuted, in: RoundedRectangle(cornerRadius: MokunRadius.inlineCode, style: .continuous))
                }
                .buttonStyle(.plain)
                .padding(6)
                .transition(.opacity.animation(MokunMotion.quick))
            }
        }
        .overlay {
            if !embedded {
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
        .onHover { hovering in
            withAnimation(MokunMotion.quick) { isHovering = hovering }
        }
        .copyFeedback($showCopied)
    }
}
