import AppKit
import QuickLook
import SwiftUI

struct PendingAttachment: Identifiable {
    enum Kind { case image, document }
    let id = UUID()
    /// Where the bytes came from (the user's original file, or the app's temp
    /// file for pasted data). Display only — the runtime owns the durable copy.
    let sourcePath: String
    var thumbnail: NSImage?
    let label: String
    var ipcId: String?
    /// Runtime-confirmed summary (kind, status, limitation, durable path).
    var summary: StoreAttachment?
    /// A provisional presentation guess until `attach` answers; afterwards the
    /// runtime's content-based kind.
    var kind: Kind
    /// Held for a chat that does not exist yet (`ComposerStartTarget`): nothing uploaded, so nothing to wait for.
    var isStaged = false
    var ownedTemporaryFile: URL?

    init(sourcePath: String, thumbnail: NSImage?, label: String, kind: Kind) {
        self.sourcePath = sourcePath
        self.thumbnail = kind == .image ? thumbnail : nil
        self.label = label
        self.kind = kind
    }

    mutating func confirm(_ summary: StoreAttachment) {
        ipcId = summary.id
        self.summary = summary
        if let runtimeKind = summary.kind {
            kind = runtimeKind == "image" ? .image : .document
        }
        if kind == .document { thumbnail = nil }
    }

    var docIcon: String {
        ChatAttachmentSupport.documentIcon(forPath: label, mediaClass: summary?.mediaClass)
    }

    /// Set when the runtime admitted the file but could read it only partly.
    var limitationMessage: String? {
        guard summary?.isLimited == true else { return nil }
        return summary?.limitation?.message ?? String(localized: "Mokun could only partly read this file.")
    }

    /// The runtime's durable copy once known (the path sent messages carry).
    var displayPath: String {
        summary?.originalPath ?? sourcePath
    }
}

/// One attachment in the context strip: a thumbnail or document glyph and the
/// name (name only in the tooltip when the strip is icon-only), a spinner while
/// the runtime has not confirmed it, a warning tone when it read the file only
/// partly.
struct ComposerAttachmentChip: View {
    let attachment: PendingAttachment
    let showsLabel: Bool
    let onRemove: () -> Void

    @State private var previewed: URL?

    private var ready: Bool { attachment.ipcId != nil || attachment.isStaged }
    private var limitation: String? { ready ? attachment.limitationMessage : nil }

    var body: some View {
        MokunChip(tone: limitation == nil ? .neutral : .warning) {
            Button { previewed = URL(fileURLWithPath: attachment.sourcePath) } label: {
                HStack(spacing: 6) {
                    glyph
                    if showsLabel {
                        Text(attachment.label)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .frame(maxWidth: 140, alignment: .leading)
                            .foregroundStyle(ready ? MokunTheme.ink : MokunTheme.inkSecondary)
                    }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text(verbatim: attachment.label))
            .accessibilityHint("Preview")
            if !ready {
                MokunSpinner(size: .mini)
            } else if limitation != nil {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                    .accessibilityLabel("Limited: \(limitation ?? "")")
            }
            Button(action: onRemove) {
                Image(systemName: "xmark")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .bold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            }
            .buttonStyle(.plain)
            .help("Remove attachment")
            .accessibilityLabel("Remove attachment")
        }
        .help(limitation ?? attachment.label)
        .quickLookPreview($previewed)
        .mokunContextMenu {
            Button("Remove") { onRemove() }
        }
        .transition(.scale(scale: 0.85, anchor: .bottomLeading).combined(with: .opacity))
    }

    @ViewBuilder
    private var glyph: some View {
        if let image = attachment.thumbnail {
            Image(nsImage: image)
                .resizable()
                .scaledToFill()
                .frame(width: MokunIconSize.prominent, height: MokunIconSize.prominent)
                .clipShape(RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous))
        } else {
            Image(systemName: attachment.docIcon)
                .font(MokunType.glyph(MokunIconSize.inline, weight: .medium))
                .foregroundStyle(MokunTheme.accent)
                .accessibilityHidden(true)
        }
    }
}

/// A picked reference (browser element) — a compact capsule like an inline
/// mention: the element's tag, what it says, and page + selector on hover.
/// Used in the composer (removable) and in sent messages.
struct ReferenceChip: View {
    let reference: AttachmentReference
    var onRemove: (() -> Void)? = nil
    /// The composer's strip sizes it as a chip; sent messages keep the roomier capsule.
    var height: CGFloat = 32

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "cursorarrow.rays")
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .foregroundStyle(MokunTheme.accent)
                .accessibilityHidden(true)
            Text(verbatim: "<\(reference.tag)>")
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(MokunTheme.accent)
            if let caption = reference.caption {
                Text(caption)
                    .font(MokunTheme.chromeFont(MokunType.bodySmall, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(maxWidth: 180, alignment: .leading)
                    .fixedSize(horizontal: true, vertical: false)
            }
            if let onRemove {
                Button(action: onRemove) {
                    Image(systemName: "xmark")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                }
                .buttonStyle(.plain)
                .help("Remove reference")
                .accessibilityLabel("Remove reference")
            }
        }
        .padding(.horizontal, 10)
        .frame(height: height)
        .background(Capsule(style: .continuous).fill(MokunTheme.accent.opacity(MokunOpacity.hoverFill)))
        .overlay(Capsule(style: .continuous).strokeBorder(MokunTheme.accentFill.opacity(MokunOpacity.tintStrong), lineWidth: 1))
        .clipShape(Capsule(style: .continuous))
        .help(reference.detail)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Page element \(reference.tag) \(reference.caption ?? "")")
        .transition(.scale(scale: 0.85, anchor: .bottomLeading).combined(with: .opacity))
    }
}
