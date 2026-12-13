import AppKit
import SwiftUI

struct AttachedImageThumbnail: View {
    let path: String
    @State private var image: NSImage?

    init(path: String) {
        self.path = path
        // Seed from cache so a remount paints instantly instead of flashing the
        // gray placeholder while the detached load runs.
        _image = State(initialValue: LocalImageCache.cached(for: URL(fileURLWithPath: path)))
    }

    var body: some View {
        Group {
            if let img = image {
                Image(nsImage: img)
                    .resizable()
                    .scaledToFill()
                    .frame(maxWidth: 200, maxHeight: 150)
                    .clipped()
                    .clipShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                    )
            } else {
                RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                    .fill(MokunTheme.panelMuted)
                    .frame(width: 120, height: 80)
                    .overlay {
                        Image(systemName: "photo")
                            .foregroundStyle(MokunTheme.inkMuted)
                            .accessibilityHidden(true)
                    }
            }
        }
        .task(id: path) {
            if image != nil { return }   // already seeded from cache
            let url = URL(fileURLWithPath: path)
            let loaded = await Task.detached(priority: .userInitiated) {
                LocalImageCache.image(for: url)
            }.value
            await MainActor.run { image = loaded }
        }
    }
}

struct AttachedDocumentChip: View {
    let document: StoreDocumentAttachment

    private var subtitle: String {
        guard let chars = document.chars, chars > 0 else { return String(localized: "Attached document") }
        if chars >= 1000 {
            return String(localized: "\(chars / 1000)k chars read")
        }
        return String(localized: "\(chars) chars read")
    }

    private var iconName: String {
        ChatAttachmentSupport.documentIcon(forPath: document.filename)
    }

    var body: some View {
        HStack(spacing: 8) {
            ZStack {
                RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                    .fill(MokunTheme.panelMuted)
                    .frame(width: 38, height: 38)
                Image(systemName: iconName)
                    .font(MokunType.glyph(MokunIconSize.toolbar, weight: .medium))
                    .foregroundStyle(MokunTheme.accent)
                    .accessibilityHidden(true)
            }

            VStack(alignment: .leading, spacing: 2) {
                Text(document.filename)
                    .font(MokunTheme.chromeFont(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Text(subtitle)
                    .font(MokunTheme.chromeFont(MokunType.badge))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .frame(maxWidth: 160, alignment: .leading)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
        )
    }
}
