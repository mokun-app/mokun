import MokunGUIKit
import SwiftUI
import UIKit

/// What a user message carried: pictures as thumbnails that open full screen (zoom, share) like the
/// Mac's, documents as filename chips. The files live on the Mac and come over the artifacts route.
struct SentAttachmentChips: View {
    let chips: [MessageAttachmentChip]

    var body: some View {
        // A row that fits stands still; only an overflowing one scrolls, with its edge fade.
        ViewThatFits(in: .horizontal) {
            row
            CompanionHorizontalStrip { row }
                .defaultScrollAnchor(.trailing)
        }
    }

    private var row: some View {
        HStack(spacing: CompanionSpace.s6) {
            ForEach(chips) { chip in
                if let path = chip.imagePath {
                    SentImageThumbnail(path: path, name: chip.name)
                } else {
                    documentChip(chip)
                }
            }
        }
    }

    private func documentChip(_ chip: MessageAttachmentChip) -> some View {
        HStack(spacing: CompanionSpace.s6) {
            Image(systemName: chip.iconName)
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .accessibilityHidden(true)
            Text(chip.name)
                .companionFont(CompanionTheme.chrome(CompanionType.caption))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .lineLimit(1)
                .truncationMode(.middle)
                .frame(maxWidth: 180)
        }
        .padding(.horizontal, CompanionSpace.s10)
        .padding(.vertical, CompanionSpace.s6)
        .background(CompanionTheme.chromeFill, in: Capsule())
        .overlay(Capsule().stroke(CompanionTheme.borderSoft, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Attachment \(chip.name)")
    }
}

/// One sent picture at the Mac's thumbnail size; a tap opens it through the chat's file links.
struct SentImageThumbnail: View {
    let path: String
    let name: String
    @Environment(\.chatFileContext) private var context
    @Environment(\.displayScale) private var displayScale
    @Environment(\.openURL) private var openURL
    @State private var image: UIImage?

    /// The Mac's `AttachedImageThumbnail` box.
    private static let maxSize = CGSize(width: 200, height: 150)
    private static let placeholderSize = CGSize(width: 120, height: 80)

    private var ref: String? { context.flatMap { ChatFileLink.ref(forPath: path, base: $0.base) } }

    var body: some View {
        Button {
            Haptics.selection()
            // The wire names a chat's own file relative to the chat (`uploads/…`), a foreign one absolute.
            if let link = ChatFileLink.link(forPath: path) { openURL(link) }
        } label: {
            picture
                .clipShape(RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous)
                        .stroke(CompanionTheme.borderSoft, lineWidth: 1)
                )
                .contentShape(RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Attachment \(name)")
        .task(id: ref) { await load() }
    }

    @ViewBuilder
    private var picture: some View {
        if let image {
            Image(uiImage: image)
                .resizable()
                .scaledToFill()
                .frame(width: Self.fitted(image.size).width, height: Self.fitted(image.size).height)
        } else {
            CompanionTheme.panelMuted
                .frame(width: Self.placeholderSize.width, height: Self.placeholderSize.height)
                .overlay {
                    Image(systemName: "photo")
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .accessibilityHidden(true)
                }
        }
    }

    /// The picture's own aspect inside the thumbnail box, never upscaled.
    static func fitted(_ size: CGSize) -> CGSize {
        guard size.width > 0, size.height > 0 else { return placeholderSize }
        let scale = min(1, maxSize.width / size.width, maxSize.height / size.height)
        return CGSize(width: (size.width * scale).rounded(), height: (size.height * scale).rounded())
    }

    private func load() async {
        guard let ref, let context else { return }
        if let hit = MarkdownImageCache.cached(ref: ref, context: context) {
            image = hit
            return
        }
        image = await MarkdownImageCache.load(ref: ref, context: context, scale: displayScale)
    }
}

extension MessageCitation {
    /// What a source chip names: the site for a web page (no "www."), else the title or file name.
    var chipLabel: String {
        guard let host = webURL?.host(), !host.isEmpty else { return displayTitle }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }
}

/// Sources under an assistant answer: numbered dot + site, the rest behind "+N". Web sources open in
/// the browser; `file://` sources live on the Mac and are shown by name only.
struct AnswerSourceChips: View {
    let citations: [MessageCitation]
    /// Chips shown before "+N".
    static let collapsedCount = 2
    @State private var showsAll = false
    @Environment(\.openURL) private var openURL

    private var shown: ArraySlice<MessageCitation> {
        showsAll ? citations[...] : citations.prefix(Self.collapsedCount)
    }

    var body: some View {
        CompanionHorizontalStrip {
            HStack(spacing: CompanionSpace.s6) {
                ForEach(Array(shown.enumerated()), id: \.offset) { index, citation in
                    if let url = citation.webURL {
                        Button { openURL(url) } label: { chip(index, citation) }
                            .buttonStyle(.plain)
                            .accessibilityHint("Opens the source")
                    } else {
                        chip(index, citation)
                    }
                }
                if !showsAll, citations.count > Self.collapsedCount {
                    Button {
                        Haptics.selection()
                        showsAll = true
                    } label: {
                        Text(verbatim: "+\(citations.count - Self.collapsedCount)")
                            .companionFont(CompanionTheme.chrome(CompanionType.caption))
                            .foregroundStyle(CompanionTheme.inkSecondary)
                            .padding(.horizontal, CompanionSpace.s10)
                            .padding(.vertical, CompanionSpace.s4)
                            .background(CompanionTheme.panelBackground, in: Capsule())
                            .overlay(Capsule().stroke(CompanionTheme.borderSoft, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func chip(_ index: Int, _ citation: MessageCitation) -> some View {
        HStack(spacing: CompanionSpace.s6) {
            Text(verbatim: "\(index + 1)")
                .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .semibold))
                .foregroundStyle(CompanionTheme.onAccent)
                .frame(width: CompanionIconSize.control, height: CompanionIconSize.control)
                .background { CompanionAccentFill(shape: Circle()) }
            Text(citation.chipLabel)
                .companionFont(CompanionTheme.chrome(CompanionType.caption))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .lineLimit(1)
                .truncationMode(.middle)
                .frame(maxWidth: 180)
        }
        .padding(.leading, CompanionSpace.s4)
        .padding(.trailing, CompanionSpace.s10)
        .padding(.vertical, CompanionSpace.s4)
        .background(CompanionTheme.panelBackground, in: Capsule())
        .overlay(Capsule().stroke(CompanionTheme.borderSoft, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Source \(index + 1): \(citation.displayTitle)")
    }
}
