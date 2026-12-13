import SwiftUI

/// "Format" under the composer: one tile per output type the runtime catalog
/// serves (its Phosphor icon, title and description), then the pack templates
/// of the chosen type as a "Starting point" row. A new runtime type shows up
/// here with no client change.
struct DesignTemplateGrid: View {
    @Environment(DesignTabStore.self) private var store
    @AppStorage(MokunDefaultsKey.designTemplateGridExpanded) private var isExpanded = MokunDefaultsKey.Default.designTemplateGridExpanded

    var body: some View {
        let pack = store.pack
        let selected = store.draft.selectedType(in: pack)
        let templates = pack.templates(for: selected)
        let chosenTemplate = store.draft.selectedTemplate(in: pack)
        VStack(alignment: .leading, spacing: 12) {
            Button {
                isExpanded.toggle()
            } label: {
                HStack(spacing: 6) {
                    Text("Format")
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    MokunSymbolImage(name: isExpanded ? "chevron.up" : "chevron.down", pointSize: MokunIconSize.chevron, weight: .bold)
                    if !isExpanded, let type = pack.outputType(selected) {
                        Text("· \(type.title)")
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                .foregroundStyle(MokunTheme.inkSecondary)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help(isExpanded ? String(localized: "Hide the formats") : String(localized: "Show the formats"))

            if isExpanded, let notice = store.packNotice {
                DesignPackNoticeView(state: notice)
            } else if isExpanded {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 116, maximum: 170), spacing: 10)], spacing: 10) {
                    ForEach(pack.outputTypes) { type in
                        DesignTypeTile(type: type, isSelected: type.id == selected) {
                            store.draft.selectType(type.id, in: pack)
                        }
                    }
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel("What to create")

                if let type = pack.outputType(selected), !type.description.isEmpty {
                    Text(type.description)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if !templates.isEmpty, let type = pack.outputType(selected) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Starting point")
                            .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                            .foregroundStyle(MokunTheme.inkMuted)
                        MokunHorizontalStrip {
                            LazyHStack(alignment: .top, spacing: 12) {
                                ForEach(templates) { entry in
                                    DesignTemplateCard(
                                        entry: entry,
                                        typeIcon: type.icon,
                                        isSelected: entry.id == chosenTemplate,
                                        width: 200
                                    ) { store.draft.toggleTemplate(entry) }
                                }
                            }
                            .padding(2)
                        }
                        .accessibilityElement(children: .contain)
                        .accessibilityLabel("Template")
                    }
                }
            }

            if !pack.available, store.packNotice == nil {
                Text("Templates come with the design pack. Every kind of design also starts from the brief alone.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.emptyCard, style: .continuous)
                .fill(MokunTheme.panelMuted.opacity(MokunOpacity.faint))
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.emptyCard, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed), lineWidth: 1)
        )
    }
}

/// The catalog is still loading, or could not be loaded: what the start page
/// shows in place of an empty catalog, with a retry.
struct DesignPackNoticeView: View {
    let state: DesignPackState

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        switch state {
        case .loading:
            HStack(spacing: 8) {
                MokunSpinner()
                Text("Loading the design catalog…")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .accessibilityElement(children: .combine)
        case .failed(let message):
            MokunNoticeCard(
                tone: .danger,
                content: { MokunNoticeText(message) },
                trailing: {
                    Button("Retry") { Task { await store.loadPack() } }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            )
        case .loaded:
            EmptyView()
        }
    }
}

/// One output type: its icon large on a soft page, its name under it.
struct DesignTypeTile: View {
    let type: DesignOutputTypeEntry
    let isSelected: Bool
    let action: () -> Void

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        let page = RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
        Button(action: action) {
            VStack(spacing: 10) {
                PhosphorGlyph(scalar: PhosphorIcons.resolve(type.icon).scalar, size: 28)
                    .foregroundStyle(isSelected ? MokunTheme.accent : MokunTheme.inkSecondary)
                    .frame(width: 58, height: 66)
                    .background(page.fill(MokunTheme.panelBackground))
                    .overlay(page.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
                    .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.subtleFill), radius: 3, y: 2)
                Text(type.title)
                    .font(MokunType.chrome(MokunType.caption, weight: isSelected ? .semibold : .medium))
                    .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
            }
            .padding(.vertical, 12)
            .padding(.horizontal, 6)
            .frame(maxWidth: .infinity, minHeight: 118)
            .background(shape.fill(isSelected ? MokunTheme.panelBackground : (isHovered ? MokunTheme.panelBackground.opacity(MokunOpacity.dimmed) : Color.clear)))
            .overlay(shape.stroke(isSelected ? MokunTheme.accentFill.opacity(MokunOpacity.dimmed) : Color.clear, lineWidth: 1.5))
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
        .help(type.description.isEmpty ? type.title : type.description)
        .accessibilityLabel(type.title)
        .accessibilityHint(type.description)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
