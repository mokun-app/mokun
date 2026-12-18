// Chat/MarkdownRichBlocks.swift
// Math, details, HTML snippet, and footnotes block views
// extracted from MarkdownRenderer.swift.

import MokunGUIKit
import SwiftUI

struct MathBlock: View {
    let expression: String
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        BrowserRenderedBlock(
            title: String(localized: "Math"),
            systemImage: "function",
            html: WebPreviewHTML.math(expression, theme: .current(colorScheme), embedded: true),
            minContentHeight: 92,
            maxContentHeight: 360,
            autoHeight: true
        )
    }
}

struct DetailsBlock: View {
    let summary: String
    let blocks: [MarkdownText.Block]
    @State private var isExpanded = true
    @Environment(\.markdownBodyFace) private var bodyFace

    var body: some View {
        DisclosureGroup(isExpanded: $isExpanded) {
            MarkdownBlockStack(blocks: blocks)
            .padding(.top, 8)
            .padding(.leading, 2)
        } label: {
            MarkdownProseView(
                summary,
                lineSpacingScale: 0.1,
                font: MokunTheme.bodyFont(MokunType.body, face: bodyFace, weight: .semibold)
            )
        }
        .tint(MokunTheme.accent)
        .padding(12)
        .background(MokunTheme.panelBackground.opacity(MokunOpacity.dimmed))
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
        )
    }
}

struct HTMLSnippetBlock: View {
    let html: String
    @State private var showPreview = false
    @State private var isExpanded = false
    @State private var showCopied = false
    @State private var highlight: HighlightedCode? = nil
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.colorScheme) private var colorScheme

    private var trimmedCode: String {
        html.trimmingCharacters(in: .init(charactersIn: "\n"))
    }

    private var highlightKey: String {
        "\(trimmedCode)|\(codeFontSize)|\(colorScheme == .dark)"
    }

    private var highlighted: AttributedString? { highlight?.text(for: highlightKey) }

    private var codeFontSize: CGFloat { MokunType.proseMatchedMonoSize(fontSize) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // ── Header bar (always visible) ──────────────────────────────
            HStack(spacing: 6) {
                Image(systemName: "chevron.left.forwardslash.chevron.right")
                    .font(MokunType.glyph(MokunIconSize.inline, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
                Text("HTML")
                    .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.badge, max: MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)

                Spacer()

                // Copy source (always available)
                Button {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(trimmedCode, forType: .string)
                    showCopied = true
                } label: {
                    Image(systemName: showCopied ? "checkmark" : "doc.on.doc")
                        .font(MokunType.glyph(MokunIconSize.inline, weight: .medium))
                        .foregroundStyle(showCopied ? MokunTheme.success : MokunTheme.inkMuted)
                        .mokunSwap(on: showCopied)
                        .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                        .contentShape(Rectangle())
                        .accessibilityHidden(true)
                }
                .buttonStyle(.plain)
                .help("Copy HTML source")
                .accessibilityLabel("Copy HTML source")

                // Expand (only in preview mode)
                if showPreview {
                    Button {
                        withAnimation(MokunMotion.standard) { isExpanded.toggle() }
                    } label: {
                        Image(systemName: isExpanded
                              ? "arrow.down.right.and.arrow.up.left"
                              : "arrow.up.left.and.arrow.down.right")
                            .font(MokunType.glyph(MokunIconSize.inline, weight: .medium))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                            .contentShape(Rectangle())
                            .accessibilityHidden(true)
                    }
                    .buttonStyle(.plain)
                    .help(isExpanded ? String(localized: "Collapse preview") : String(localized: "Expand preview"))
                    .accessibilityLabel(isExpanded ? String(localized: "Collapse preview") : String(localized: "Expand preview"))
                    .transition(.opacity)
                }

                // Preview ↔ Code toggle
                Button {
                    withAnimation(MokunMotion.standard) { showPreview.toggle() }
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: showPreview ? "chevron.left.forwardslash.chevron.right" : "play.fill")
                            .font(MokunType.glyph(MokunIconSize.tiny, weight: .bold))
                            .accessibilityHidden(true)
                        Text(showPreview ? String(localized: "Code") : String(localized: "Preview"))
                            .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.badge, max: MokunType.caption, weight: .semibold))
                    }
                    .foregroundStyle(showPreview ? MokunTheme.inkSecondary : MokunTheme.accent)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(
                        RoundedRectangle(cornerRadius: MokunRadius.badge, style: .continuous)
                            .fill(showPreview
                                  ? MokunTheme.panelMuted.opacity(MokunOpacity.strong)
                                  : MokunTheme.accent.opacity(MokunOpacity.tint))
                            .overlay(
                                RoundedRectangle(cornerRadius: MokunRadius.badge, style: .continuous)
                                    .stroke(showPreview
                                            ? MokunTheme.borderSoft.opacity(MokunOpacity.dimmed)
                                            : MokunTheme.accentFill.opacity(MokunOpacity.tintStrong), lineWidth: 0.75)
                            )
                    )
                }
                .buttonStyle(.plain)
                .help(showPreview ? String(localized: "Show source code") : String(localized: "Render HTML"))
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(MokunTheme.panelBackground)

            MokunDivider(strength: .hairline)

            // ── Content area: code OR rendered preview ───────────────────
            if showPreview {
                MarkdownWebView(html: WebPreviewHTML.document(html, theme: .current(colorScheme)))
                    .background(MokunTheme.panelBackground.opacity(MokunOpacity.hitTarget))
                    .frame(height: isExpanded ? 560 : 320)
                    .animation(MokunMotion.standard, value: isExpanded)
                    .transition(.opacity)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    Group {
                        if let hl = highlighted {
                            Text(hl)
                        } else {
                            Text(trimmedCode)
                                .font(MokunType.mono(codeFontSize))
                                .foregroundStyle(MokunTheme.ink)
                        }
                    }
                    .textSelection(.enabled)
                    .fixedSize(horizontal: true, vertical: false)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .padding(.bottom, 2)
                }
                .transition(.opacity)
            }
        }
        .task(id: highlightKey) {
            let key = highlightKey
            let result = await SyntaxHighlighter.highlightOffMain(
                code: trimmedCode,
                language: "html",
                fontSize: codeFontSize,
                colorScheme: colorScheme
            )
            guard !Task.isCancelled else { return }
            highlight = result.map { HighlightedCode(key: key, text: $0) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(MokunTheme.panelBackground)
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
        .copyFeedback($showCopied)
    }
}

struct FootnotesBlock: View {
    let footnotes: [MarkdownText.Footnote]
    @Environment(\.markdownBodyFace) private var bodyFace

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Divider()
                .padding(.bottom, 2)
            Text("Footnotes")
                .mokunSectionLabel()
            ForEach(footnotes) { note in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("\(note.number)")
                        .font(MokunTheme.chromeFont(MokunType.badge, weight: .bold))
                        .foregroundStyle(MokunTheme.onAccent)
                        .frame(width: 18, height: 18)
                        .background(MokunTheme.accentFill, in: Circle())
                    InlineMarkdown(note.text, lineSpacingScale: 0.12, font: MokunTheme.bodyFont(MokunType.bodySmall, face: bodyFace))
                }
            }
        }
        .padding(.top, 6)
    }
}
