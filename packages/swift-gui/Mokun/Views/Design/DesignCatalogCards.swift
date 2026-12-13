import SwiftUI

/// A catalog entry's picture as the runtime renders it: a template's
/// example page or a design system's specimen card. It asks for itself when
/// it scrolls into view; while the runtime renders it shows a skeleton, and a
/// runtime without previews (or without Chromium) keeps `fallback`.
struct DesignCatalogPreviewImage<Fallback: View>: View {
    let kind: DesignCatalogPreviewKind
    let id: String
    @ViewBuilder let fallback: () -> Fallback

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        let previews = store.catalogPreviews
        // A template tile asks again when the composer's design system changes.
        let system = kind == .template ? previews.templateSystem ?? "" : ""
        Color.clear
            .aspectRatio(16.0 / 10.0, contentMode: .fit)
            .overlay {
                if let image = previews.image(kind, id) {
                    Image(nsImage: image)
                        .resizable()
                        .aspectRatio(contentMode: .fill)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                        .transition(.opacity)
                } else if previews.isLoading(kind, id) {
                    MokunSkeletonBar(height: 400, cornerRadius: 0, opacity: 0.35)
                } else {
                    fallback()
                }
            }
            .clipped()
            .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
            .animation(MokunMotion.standard, value: previews.image(kind, id) != nil)
            .task(id: "\(kind.rawValue):\(id):\(system)") { previews.load([(kind, id)]) }
            .accessibilityHidden(true)
    }
}

/// One pack template as a card: its example page, its name and what it is for.
/// Picking it selects its type too (`DesignDraft.toggleTemplate`).
struct DesignTemplateCard: View {
    let entry: DesignTemplateEntry
    let typeIcon: String
    let isSelected: Bool
    var width: CGFloat? = nil
    let action: () -> Void

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        Button(action: action) {
            VStack(alignment: .leading, spacing: 0) {
                DesignCatalogPreviewImage(kind: .template, id: entry.id) {
                    PhosphorGlyph(scalar: PhosphorIcons.resolve(typeIcon).scalar, size: 28)
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(entry.title)
                        .font(MokunType.chrome(MokunType.label, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    Text(entry.description.isEmpty ? " " : entry.description)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(2, reservesSpace: true)
                        .multilineTextAlignment(.leading)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
            }
            .frame(width: width)
            .background(shape.fill(MokunTheme.panelBackground))
            .clipShape(shape)
            .overlay(
                shape.stroke(
                    isSelected ? MokunTheme.accentFill : (isHovered ? MokunTheme.border : MokunTheme.borderSoft),
                    lineWidth: isSelected ? 2 : 1
                )
            )
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
        .help(entry.description.isEmpty ? String(localized: "Start from \(entry.title)") : entry.description)
        .accessibilityLabel(entry.title)
        .accessibilityHint(entry.description)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
