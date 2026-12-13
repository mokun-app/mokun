import SwiftUI

/// The designs of the Mac's Design tab, to look at and comment on. Designs are made, changed and shared on the
/// computer; the phone only reads them.
struct DesignsPage: View {
    @EnvironmentObject private var api: CompanionAPI
    @State private var catalog = DesignCatalog()
    @State private var viewing: DesignSummary?

    private var designs: [DesignSummary] {
        DesignListing.summaries(
            catalog: api.projectCatalog ?? [], folderNames: api.designFolderNames, designChats: api.designChats)
    }

    var body: some View {
        List {
            Section {
                ForEach(designs) { design in
                    Button {
                        Haptics.selection()
                        viewing = design
                    } label: {
                        HStack {
                            DesignRow(design: design)
                            Spacer(minLength: CompanionSpace.s0)
                            Image(systemName: "chevron.right")
                                .companionFont(CompanionTheme.chrome(CompanionIconSize.chevron, weight: .semibold))
                                .foregroundStyle(CompanionTheme.inkMuted)
                                .accessibilityHidden(true)
                        }
                    }
                    .buttonStyle(.plain)
                    .listRowBackground(CompanionTheme.panelBackground)
                }
            } footer: {
                if !designs.isEmpty {
                    Text("To change a design, open it on your \(api.hostKind.name).")
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                }
            }
        }
        .scrollContentBackground(.hidden)
        .companionGroundBackground()
        .overlay {
            if designs.isEmpty {
                CompanionEmptyState(
                    title: Text("No designs yet"), systemImage: "square.on.square.dashed",
                    message: Text("Designs you make on your \(api.hostKind.name) show up here."))
            }
        }
        .navigationTitle("Designs")
        .navigationBarTitleDisplayMode(.large)
        .refreshable {
            await api.refreshSessions()
            // All designs at once; a row that is already loading is being read as fresh as this read would be.
            let reads = designs.map { design in Task { await catalog.load(design, using: api, force: true) } }
            for read in reads { await read.value }
        }
        // The cover is a presentation of its own: it reads the catalog only when the environment is set
        // outside it.
        .pageViewerCover(item: $viewing) { DesignViewer(design: $0) }
        .environment(catalog)
    }
}

/// One design: its newest page as a picture, the name and the folder it sits in.
private struct DesignRow: View {
    let design: DesignSummary
    @Environment(DesignCatalog.self) private var catalog
    @EnvironmentObject private var api: CompanionAPI

    var body: some View {
        HStack(spacing: CompanionSpace.s12) {
            DesignThumbnail(page: catalog.pages(of: design).first)
                .frame(width: DesignThumbnail.rowWidth, height: DesignThumbnail.rowHeight)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(design.name)
                    .companionFont(CompanionTheme.chrome(CompanionType.body, weight: .medium))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(2)
                if let folder = design.folderName {
                    Text(folder)
                        .companionFont(CompanionTheme.chrome(CompanionType.caption))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .lineLimit(1)
                }
            }
        }
        .padding(.vertical, CompanionSpace.s4)
        .task { await catalog.load(design, using: api) }
    }
}

/// A page's picture, asked of the Mac when it first shows; a quiet frame until it arrives or when there is none.
struct DesignThumbnail: View {
    static let rowWidth: CGFloat = 80
    static let rowHeight: CGFloat = 56

    let page: DesignPageRef?
    @Environment(DesignCatalog.self) private var catalog
    @EnvironmentObject private var api: CompanionAPI
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: CompanionRadius.row, style: .continuous)
                .fill(CompanionTheme.sidebarBackground)
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                Image(systemName: "photo")
                    .companionFont(CompanionTheme.chrome(CompanionIconSize.large))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: CompanionRadius.row, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: CompanionRadius.row, style: .continuous).stroke(CompanionTheme.borderSoft, lineWidth: 1))
        .accessibilityHidden(true)
        .task(id: page?.pictureKey) {
            guard let page else { image = nil; return }
            image = await catalog.picture(of: page, using: api)
        }
    }
}

#Preview("Designs") {
    NavigationStack { DesignsPage() }
        .environmentObject(CompanionAPI())
}
