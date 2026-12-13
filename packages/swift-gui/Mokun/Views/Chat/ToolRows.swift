// Chat/ToolRows.swift
// Inline widgets emitted by tool calls.
//
// The turn rail in TurnSegmentedTimeline is the only tool-row renderer; this
// file holds the inline-widget surface, which the rail does not own:
// the group row, the follow-up reply row and the chart drawing.

import AppKit
import SwiftUI
import Foundation

/// Renders the inline widgets attached to a batch of tool messages.
struct InlineWidgetGroupRow: View {
    let messages: [StoreMessage]

    /// Each widget with the id of the message that carries it (the answer target).
    private var inlineWidgets: [(messageId: String, widget: InlineWidget)] {
        var seen = Set<String>()
        return messages.compactMap { message in
            guard let widget = message.inlineWidget,
                  seen.insert(inlineWidgetSignature(widget)).inserted
            else { return nil }
            return (message.id, widget)
        }
    }

    var body: some View {
        if inlineWidgets.isEmpty {
            EmptyView()
        } else {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(inlineWidgets, id: \.messageId) { entry in
                    InlineWidgetView(widget: entry.widget, messageId: entry.messageId)
                }
            }
            .padding(.trailing, 10)
            .padding(.bottom, 4)
            .padding(.leading, ChatGutter.rowHorizontal + ChatGutter.headerPaddingH)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

private func inlineWidgetSignature(_ widget: InlineWidget) -> String {
    let itemSignature = (widget.items ?? [])
        .map { item in
            [
                item.title,
                item.subtitle ?? "",
                item.detail ?? "",
                item.status ?? "",
                item.imageUrl ?? "",
                item.linkUrl ?? ""
            ].joined(separator: "\u{1F}")
        }
        .joined(separator: "\u{1E}")
    if !itemSignature.isEmpty {
        return [widget.kind, itemSignature].joined(separator: "\u{1D}")
    }

    let metricSignature = (widget.metrics ?? [])
        .map { metric in
            [metric.label, metric.value, metric.detail ?? "", metric.tone ?? ""].joined(separator: "\u{1F}")
        }
        .joined(separator: "\u{1E}")
    if !metricSignature.isEmpty {
        return [widget.kind, metricSignature].joined(separator: "\u{1D}")
    }

    return [widget.kind, widget.title, widget.subtitle ?? ""].joined(separator: "\u{1D}")
}

/// Follow-up replies under a widget: the button text is the message a click
/// sends. Answered widgets mark the chosen reply and leave the rest inert.
struct InlineWidgetRepliesRow: View {
    let replies: [String]
    let answered: InlineWidgetChoice?
    /// Nil when the widget cannot answer now.
    let answer: ((InlineWidgetChoice) -> Void)?

    var body: some View {
        FlowLayout(spacing: 6) {
            ForEach(Array(replies.enumerated()), id: \.offset) { index, reply in
                let target = InlineWidgetChoice(reply: index)
                let chosen = answered == target
                Button { answer?(target) } label: {
                    HStack(spacing: 4) {
                        if chosen {
                            Image(systemName: "checkmark")
                                .font(MokunType.glyph(MokunIconSize.tiny, weight: .bold))
                                .accessibilityHidden(true)
                        }
                        Text(reply).lineLimit(1)
                    }
                }
                .modifier(InlineWidgetReplyStyle(chosen: chosen))
                .disabled(answer == nil)
                .help(reply)
                .accessibilityAddTraits(chosen ? .isSelected : [])
            }
        }
    }
}

private struct InlineWidgetReplyStyle: ViewModifier {
    let chosen: Bool

    func body(content: Content) -> some View {
        if chosen {
            content.buttonStyle(MokunPrimaryButtonStyle(size: .compact))
        } else {
            content.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
    }
}

extension View {
    /// The answered state of a clickable widget item: a check on the chosen one,
    /// the other targets dimmed.
    func inlineWidgetChoiceMark(chosen: Bool, dimmed: Bool) -> some View {
        self
            .overlay(alignment: .topTrailing) {
                if chosen {
                    MokunCheckBadge(size: 14)
                        .padding(6)
                }
            }
            .opacity(dimmed ? 0.55 : 1)
    }
}

/// The runtime's chart drawing (`chart-svg.ts`, host ink): `currentColor`
/// becomes this theme's ink and AppKit draws the SVG — no web view, no second
/// chart renderer.
struct InlineWidgetChartView: View {
    let svg: String?
    let title: String
    @Environment(\.self) private var environment

    private static let cache = NSCache<NSString, NSImage>()

    var body: some View {
        if let svg, let image = Self.image(svg: svg, ink: Self.hex(MokunTheme.ink.resolve(in: environment))) {
            Image(nsImage: image)
                .resizable()
                .aspectRatio(contentMode: .fit)
                .frame(maxWidth: .infinity)
                .accessibilityLabel(title)
        }
    }

    static func hex(_ color: Color.Resolved) -> String {
        let byte = { (value: Float) in Int((min(max(value, 0), 1) * 255).rounded()) }
        return String(format: "#%02X%02X%02X", byte(color.red), byte(color.green), byte(color.blue))
    }

    static func image(svg: String, ink: String) -> NSImage? {
        guard svg.hasPrefix("<svg ") else { return nil }
        let inked = svg.replacingOccurrences(of: "currentColor", with: ink)
        let key = inked as NSString
        if let cached = cache.object(forKey: key) { return cached }
        guard let image = NSImage(data: Data(inked.utf8)) else { return nil }
        cache.setObject(image, forKey: key)
        return image
    }
}
