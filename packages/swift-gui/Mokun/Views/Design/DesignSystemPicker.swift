import AppKit
import SwiftUI
import UniformTypeIdentifiers

/// The start page composer's Design system popover: what a design system does,
/// set one up or import one, then the shared card picker. The choice goes into the draft.
struct DesignSystemPicker: View {
    let onSetUp: () -> Void

    @Environment(DesignTabStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Set up a design system so every project starts from your colors, type and components.")
                .font(MokunType.chrome(MokunType.label))
                .foregroundStyle(MokunTheme.inkSecondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity)
            HStack(spacing: 8) {
                Button("Set up design system", action: onSetUp)
                    .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
                    .disabled(store.pack.outputType(DesignTabStore.designSystemOutputType) == nil)
                    .help("Set up a design system from your code, Figma files, logos and notes")
                // The popover leaves first: the import's progress is a dialog over the shell.
                Button("Import…") {
                    dismiss()
                    DesignSystemImport.run(store)
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(store.isImporting)
                .help("A design system folder, a .zip archive, a Markdown file, a Figma .fig file or a PowerPoint template (.pptx, .potx). It stays here for every new design.")
            }
            .frame(maxWidth: .infinity)
            DesignSystemCardPicker(
                current: store.draft.designSystem,
                isNoneCurrent: store.draft.designSystem == nil,
                isCurrent: { store.draft.designSystem == $0.id },
                onPick: { store.draft.designSystem = $0 }
            ) { _ in EmptyView() }
        }
        .padding(14)
        .frame(width: DesignSystemCardPickerLayout.popoverWidth)
    }
}

enum DesignSystemCardPickerLayout {
    /// Two cards plus the popover's padding.
    static let popoverWidth: CGFloat = 440
}

/// The catalog as cards — "None", then the systems grouped like the Design
/// systems tab (yours, styles — then category) with a filter, the specimen of
/// the current one underneath. The caller says which system is current and what
/// a pick does; `trailing` adds rows below the systems (it gets the filter text).
struct DesignSystemCardPicker<Trailing: View>: View {
    /// The system the preview panel shows.
    let current: String?
    let isNoneCurrent: Bool
    let isCurrent: (DesignSystemEntry) -> Bool
    let onPick: (String?) -> Void
    /// What "None" means where this picker sits.
    var noneBlurb = DesignSystemCard.templatesOwnLook
    @ViewBuilder let trailing: (String) -> Trailing

    @Environment(DesignTabStore.self) private var store
    @State private var query = ""

    private static var columns: [GridItem] { [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)] }

    private var systems: [DesignSystemEntry] {
        DesignTabStore.matchingSystems(store.pack.designSystems, query: query)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if store.pack.designSystems.count > 6 {
                SettingsSearchField(prompt: String(localized: "Filter design systems"), text: $query)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if query.isEmpty {
                        LazyVGrid(columns: Self.columns, spacing: 10) {
                            DesignSystemCard(system: nil, isSelected: isNoneCurrent, noneBlurb: noneBlurb) { onPick(nil) }
                        }
                    }
                    DesignSystemSectionsGrid(sections: DesignSystemSection.sections(systems), columns: Self.columns) { system in
                        DesignSystemCard(system: system, isSelected: isCurrent(system)) { onPick(system.id) }
                    }
                    if systems.isEmpty, !query.isEmpty {
                        MokunEmptyState(compact: "No design system matches “\(query)”.")
                    }
                    trailing(query)
                }
                .padding(1)
            }
            .frame(maxHeight: 360)
            if let error = store.importError {
                Text(error)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let preview = store.systemPreview, preview.id == current {
                DesignSystemPreviewPanel(preview: preview)
            }
        }
        .task(id: current) { await store.loadSystemPreview(current) }
    }
}

/// One design system as a card: the runtime's specimen of it (or its name
/// and colors), its category and summary. `system == nil` is "None" (each
/// template's own look) — named the same in the chip and here. An imported
/// system can be renamed or removed (projects that use it keep their copy).
struct DesignSystemCard: View {
    let system: DesignSystemEntry?
    let isSelected: Bool
    var noneBlurb = DesignSystemCard.templatesOwnLook
    let onSelect: () -> Void

    static var templatesOwnLook: String { String(localized: "Each template brings its own colors and type.") }

    @Environment(DesignTabStore.self) private var store
    @State private var isHovered = false
    @State private var pending: DesignSystemCardAction?

    private var title: String { system?.title ?? String(localized: "None") }

    private var eyebrow: String {
        guard let system else { return String(localized: "Design system") }
        if !system.category.isEmpty { return system.category }
        return system.imported ? String(localized: "Imported") : String(localized: "Included")
    }

    private var blurb: String {
        guard let system else { return noneBlurb }
        return system.summary
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        Button(action: onSelect) {
            VStack(alignment: .leading, spacing: 0) {
                specimen
                VStack(alignment: .leading, spacing: 4) {
                    Text(eyebrow)
                        .font(MokunType.chrome(MokunType.badge, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                    Text(title)
                        .font(MokunType.chrome(MokunType.label, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    Text(blurb)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(2, reservesSpace: true)
                        .multilineTextAlignment(.leading)
                }
                .padding(10)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(shape.fill(isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.dimmed) : MokunTheme.panelBackground))
            .clipShape(shape)
            .overlay(
                shape.stroke(
                    isSelected ? MokunTheme.accentFill.opacity(MokunOpacity.strong) : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid),
                    lineWidth: isSelected ? 2 : 1
                )
            )
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .animation(MokunMotion.quick, value: isHovered)
        .help(blurb.isEmpty ? title : blurb)
        .accessibilityLabel(title)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .overlay(alignment: .topTrailing) {
            if let system, system.imported, isHovered, pending == nil {
                MokunToolbarButton(systemImage: "xmark", help: "Remove \(system.title)", size: MokunControlSize.miniIcon) {
                    pending = .remove
                }
                .padding(6)
            }
        }
        .overlay {
            if let pending, let system {
                DesignSystemCardOverlay(
                    action: pending,
                    title: title,
                    shape: shape,
                    onCancel: { self.pending = nil },
                    onRename: { newTitle in
                        self.pending = nil
                        Task { await store.renameDesignSystem(id: system.id, title: newTitle) }
                    },
                    onRemove: {
                        self.pending = nil
                        Task { await store.removeDesignSystem(id: system.id) }
                    }
                )
            }
        }
        // After the overlays, so the pointer on the remove button is still on the card.
        .onHover { isHovered = $0 }
        .mokunContextMenu(isEnabled: !actions.isEmpty) { actionButtons }
        .accessibilityActions { actionButtons }
    }

    private var actions: [DesignSystemCardAction] { DesignSystemCardAction.offered(for: system) }

    @ViewBuilder
    private var actionButtons: some View {
        ForEach(actions) { action in
            switch action {
            case .rename:
                Button { pending = .rename } label: { Label("Rename…", mokunSymbol: MokunSymbol.edit) }
            case .remove:
                Button(role: .destructive) { pending = .remove } label: { Text("Remove…") }
            }
        }
    }

    /// The runtime's specimen card (C4: name in its heading font, palette,
    /// type sample, a button); the name and colors drawn here until it arrives
    /// or when the runtime has none.
    @ViewBuilder
    private var specimen: some View {
        if let system {
            DesignCatalogPreviewImage(kind: .system, id: system.id) { drawnSpecimen }
        } else {
            drawnSpecimen
                .aspectRatio(16.0 / 10.0, contentMode: .fit)
        }
    }

    private var drawnSpecimen: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(system?.title ?? "Aa")
                .mokunText(.panelTitle)
                .foregroundStyle(system == nil ? MokunTheme.inkMuted : MokunTheme.ink)
                .lineLimit(1)
            swatchStrip
        }
        .padding(12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
        .background(MokunTheme.panelMuted.opacity(MokunOpacity.faint))
    }

    @ViewBuilder
    private var swatchStrip: some View {
        let swatches = system?.swatches ?? []
        HStack(spacing: 0) {
            if swatches.isEmpty {
                Rectangle().fill(MokunTheme.panelMuted)
            } else {
                ForEach(Array(swatches.prefix(8).enumerated()), id: \.offset) { _, hex in
                    Rectangle().fill(DesignSwatch.color(hex) ?? MokunTheme.panelMuted)
                }
            }
        }
        .frame(height: 14)
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
                .strokeBorder(MokunTheme.ink.opacity(MokunOpacity.tint), lineWidth: 0.5)
        )
        .accessibilityHidden(true)
    }
}

/// Design systems in their sections (yours, styles), each split by category;
/// the caller draws the card.
struct DesignSystemSectionsGrid<Card: View>: View {
    let sections: [DesignSystemSection]
    let columns: [GridItem]
    @ViewBuilder let card: (DesignSystemEntry) -> Card

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            ForEach(sections) { section in
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        Text(section.title)
                            .font(MokunType.chrome(MokunType.label, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                        Text("\(section.count)")
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    .accessibilityAddTraits(.isHeader)
                    ForEach(section.categories) { category in
                        if !category.title.isEmpty {
                            Text(category.title)
                                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                                .foregroundStyle(MokunTheme.inkMuted)
                        }
                        LazyVGrid(columns: columns, spacing: 10) {
                            ForEach(category.systems) { system in card(system) }
                        }
                    }
                }
            }
        }
    }
}

/// The one import path for a design system (composer popover and the
/// Design systems tab): pick, import into the runtime library, select it.
enum DesignSystemImport {
    @MainActor
    static func run(_ store: DesignTabStore) {
        guard !store.isImporting else { return }
        let panel = NSOpenPanel()
        panel.title = String(localized: "Import a design system")
        panel.message = String(localized: "Choose a design system folder, a .zip archive, a Markdown file, a Figma .fig file or a PowerPoint template (.pptx, .potx).")
        panel.canChooseDirectories = true
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = false
        panel.allowedContentTypes = [.folder, .zip] + ["md", "markdown", "fig", "pptx", "potx"].compactMap { UTType(filenameExtension: $0) }
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            Task { @MainActor in
                if let id = await store.importDesignSystem(from: url) { store.draft.designSystem = id }
            }
        }
    }
}
