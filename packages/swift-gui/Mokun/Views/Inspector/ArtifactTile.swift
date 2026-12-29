import SwiftUI
import AppKit
import QuickLookThumbnailing

/// File card with a QuickLook thumbnail (HTML pages, PDFs, images, Office
/// documents) and a kind-tinted fallback while it renders.
struct ArtifactTile: View {
    let artifact: InspectorArtifact
    let badge: String?
    var keepAction: ArtifactKeepAction? = nil
    var contextAction: ArtifactContextAction? = nil
    /// Second line in place of the file size (the files list names the chat).
    var caption: String? = nil
    /// The chat the file belongs to; with the runtime's `canOpenInDesign` it adds "Open in Design".
    var designSessionId: String? = nil
    /// Context-menu entries the list adds above Reveal: Open in Canvas, Go to Chat.
    var canvasAction: (() -> Void)? = nil
    var chatAction: (() -> Void)? = nil
    let action: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var thumbnail: NSImage?
    @State private var sizeLabel = ""
    @State private var isHovering = false

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 0) {
                // The fixed surface sets the size; the thumbnail only fills it —
                // a wide image laid out in the stack pushed the tile past its
                // grid cell into the neighbor.
                Color.clear
                    .frame(height: 78)
                    .frame(maxWidth: .infinity)
                    .background(tint.opacity(MokunOpacity.tint))
                    .overlay {
                    if let thumbnail, artifact.kind == .image || artifact.kind == .video {
                        Image(nsImage: thumbnail)
                            .resizable()
                            .aspectRatio(contentMode: .fill)
                    } else if let thumbnail {
                        // Documents render as a page: inset with a lift, not a full-bleed white block.
                        Image(nsImage: thumbnail)
                            .resizable()
                            .aspectRatio(contentMode: .fit)
                            .clipShape(RoundedRectangle(cornerRadius: MokunRadius.thumbnail, style: .continuous))
                            .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 3, y: 1)
                            .padding(.top, 14)
                            .padding(.horizontal, 20)
                            .frame(maxHeight: .infinity, alignment: .top)
                    } else {
                        MokunSymbolImage(name: artifact.kind.icon, pointSize: MokunIconSize.prominent, weight: .semibold)
                            .foregroundStyle(tint)
                    }
                }
                .clipped()
                .overlay(alignment: .topLeading) {
                    Text(badgeLabel)
                        .font(MokunType.chrome(MokunType.badge, weight: .bold))
                        .tracking(0.4)
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .padding(.horizontal, 6)
                        .frame(height: 15)
                        .background(Capsule().fill(MokunTheme.panelBackground))
                        .padding(6)
                }
                .overlay(alignment: .topTrailing) {
                    if let badge {
                        Text(badge)
                            .font(MokunType.chrome(MokunType.badge, weight: .bold))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .padding(.horizontal, 6)
                            .frame(height: 16)
                            .background(Capsule().fill(MokunTheme.panelBackground))
                            .padding(6)
                    }
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text(artifact.displayName)
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    HStack(spacing: 4) {
                        Text(caption ?? LibraryOriginWording.text(artifact.libraryOrigin, chatTitle: nil) ?? sizeLabel)
                            .lineLimit(1)
                            .truncationMode(.tail)
                        if artifact.isKept {
                            MokunChip(size: .compact) { Text(verbatim: (keepAction?.target ?? .project).stateTitle) }
                                .fixedSize()
                        }
                        if artifact.inContext {
                            MokunChip(size: .compact) { Text("In context") }
                                .fixedSize()
                        }
                    }
                    .font(MokunType.chrome(MokunType.badge, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(MokunTheme.panelBackground)
            .clipShape(RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
                    .stroke(isHovering ? MokunTheme.accentFill.opacity(MokunOpacity.dimmed) : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
            )
            .shadow(color: MokunTheme.shadowInk.opacity(isHovering ? 0.08 : 0.03), radius: isHovering ? 8 : 4, y: 2)
            .scaleEffect(isHovering ? 1.015 : 1)
            .animation(MokunMotion.quick, value: isHovering)
            .contentShape(RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous))
        }
        .buttonStyle(.plain)
        .onHover { isHovering = $0 }
        .help(artifact.friendlyPath)
        .accessibilityLabel("\(artifact.displayName), \(artifact.kind.label)")
        .mokunContextMenu {
            ArtifactFileMenu(
                artifact: artifact,
                designSessionId: designSessionId,
                canvasAction: canvasAction,
                chatAction: chatAction,
                keepAction: keepAction,
                contextAction: contextAction
            )
        }
        // The cache is keyed by modification date, so a file revision re-asks cheaply.
        .task(id: "\(artifact.id)|\(apiService.workspace.filesRevision)") {
            thumbnail = await ArtifactThumbnails.thumbnail(for: artifact.url)
        }
        .task(id: "\(artifact.id)|\(apiService.workspace.filesRevision)") {
            let url = artifact.url
            sizeLabel = await Task.detached { InspectorArtifact.sizeLabel(of: url) }.value
        }
    }

    private var tint: Color { artifact.kind.tileTint }

    /// File extension reads shorter and more precise than the family name.
    private var badgeLabel: String {
        let ext = artifact.url.pathExtension.uppercased()
        return ext.isEmpty || ext.count > 5 ? artifact.kind.label.uppercased() : ext
    }
}

/// Save to project / Delete… offered on a file: a saved file is deleted for every chat of the project, any
/// other file of a chat can be saved. Used by the context menus and the inspector's file detail.
struct ArtifactKeepAction {
    enum Kind: Equatable {
        case keep
        case delete
    }

    let kind: Kind
    var target: FileSaveTarget = .project
    var isEnabled = true
    let perform: () -> Void

    var title: String {
        switch kind {
        case .keep: return target.actionTitle
        case .delete: return String(localized: "Delete…")
        }
    }

    /// The label of the small button in a row or the detail.
    var shortTitle: String {
        switch kind {
        case .keep: return target.actionTitle
        case .delete: return String(localized: "Delete")
        }
    }

    var systemImage: String {
        switch kind {
        case .keep: return FileSaveTarget.actionSymbol
        case .delete: return "trash"
        }
    }

    var isDestructive: Bool { kind == .delete }
}

/// Always in context / Remove from context on a project file: every chat of the project then knows (or stops
/// knowing) the file. A file still in its chat offers one action that saves it and adds it.
struct ArtifactContextAction {
    enum Kind: Equatable {
        case add
        case remove
        case keepAndAdd
    }

    let kind: Kind
    var isEnabled = true
    let perform: () -> Void

    var title: String {
        switch kind {
        case .add: return String(localized: "Always in context")
        case .remove: return String(localized: "Remove from context")
        case .keepAndAdd: return String(localized: "Save and add to context")
        }
    }

    /// The label of the small button in the detail.
    var shortTitle: String {
        switch kind {
        case .add: return String(localized: "Add")
        case .remove: return String(localized: "Remove")
        case .keepAndAdd: return String(localized: "Save and add")
        }
    }

    var systemImage: String {
        switch kind {
        case .add, .keepAndAdd: return "pin"
        case .remove: return "pin.slash"
        }
    }
}

/// The context menu of a file in a list, a grid or the chat Overview: open it, find it, then Save or Delete.
struct ArtifactFileMenu: View {
    let artifact: InspectorArtifact
    /// The chat the file belongs to; with the runtime's `canOpenInDesign` it adds "Open in Design".
    var designSessionId: String? = nil
    var canvasAction: (() -> Void)? = nil
    var chatAction: (() -> Void)? = nil
    var keepAction: ArtifactKeepAction? = nil
    var contextAction: ArtifactContextAction? = nil

    @Environment(MokunAPIService.self) private var apiService
    @Environment(DesignTabStore.self) private var designStore: DesignTabStore?

    /// The runtime's gate (`canOpenInDesign`) and a chat to ask in; the dialog is the window's one.
    private var designRequest: OpenInDesignRequest? {
        guard artifact.canOpenInDesign, let ref = artifact.ref, let designSessionId, designStore != nil else { return nil }
        return OpenInDesignRequest(name: artifact.displayName, source: .chatPage(sessionId: designSessionId, ref: ref))
    }

    var body: some View {
        Button("Open") { ArtifactWindowManager.openInBrowser(artifact: artifact, api: apiService) }
        Button("Open in window") { ArtifactWindowManager.open(artifact: artifact, context: ArtifactPageContext(api: apiService)) }
        if let canvasAction {
            Button(action: canvasAction) { Label("Open in Canvas", systemImage: "sidebar.right") }
        }
        if let request = designRequest {
            Button { designStore?.openInDesignRequest = request } label: {
                Label(MokunAction.designOpen.label, systemImage: MokunAction.designOpen.symbol)
            }
        }
        if let chatAction {
            Button(action: chatAction) { Label("Go to chat", systemImage: "bubble.left") }
        }
        Button("Reveal in Finder") { NSWorkspace.shared.activateFileViewerSelecting([artifact.url]) }
        Button("Copy path") {
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(artifact.path, forType: .string)
        }
        if keepAction != nil || contextAction != nil { Divider() }
        if let contextAction {
            Button(action: contextAction.perform) { Label(contextAction.title, systemImage: contextAction.systemImage) }
                .disabled(!contextAction.isEnabled)
        }
        if let keepAction {
            Button(role: keepAction.isDestructive ? .destructive : nil, action: keepAction.perform) {
                Label(keepAction.title, systemImage: keepAction.systemImage)
            }
            .disabled(!keepAction.isEnabled)
        }
    }
}

extension View {
    /// "Delete “name”?" for a kept file: it is the project's only copy, so the alert says who loses it and how
    /// to get it back.
    func keptFileDeleteAlert<Item>(
        _ item: Binding<Item?>,
        name: @escaping (Item) -> String,
        onDelete: @escaping (Item) -> Void
    ) -> some View {
        mokunAlert(
            LocalizedStringResource("Delete “\(item.wrappedValue.map(name) ?? "")”?"), action: .libraryRemove,
            isPresented: Binding(get: { item.wrappedValue != nil }, set: { if !$0 { item.wrappedValue = nil } }),
            presenting: item.wrappedValue
        ) { value in
            Button("Delete", role: .destructive) { onDelete(value) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("It is deleted for every chat in this project and moves to Recently deleted in the project’s files, where you can restore it until the date shown there.")
        }
    }
}

extension InspectorArtifact.Kind {
    /// Tile tint per file family — the same cue Finder/Drive use at a glance.
    var tileTint: Color {
        switch self {
        case .html: return MokunTheme.accent
        case .pdf: return .red
        case .image, .video: return .purple
        case .spreadsheet, .data: return .green
        case .presentation: return .orange
        case .document, .text: return .blue
        case .code: return .teal
        case .audio: return .pink
        case .archive, .folder, .unknown: return .gray
        }
    }
}

/// QuickLook thumbnails, memoized per path + modification date.
enum ArtifactThumbnails {
    @MainActor private static let cache = NSCache<NSString, NSImage>()

    @MainActor
    static func thumbnail(for url: URL) async -> NSImage? {
        let modified = (try? url.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
        let key = "\(url.path)|\(modified?.timeIntervalSince1970 ?? 0)" as NSString
        if let hit = cache.object(forKey: key) { return hit }
        let request = QLThumbnailGenerator.Request(
            fileAt: url,
            size: CGSize(width: 260, height: 170),
            scale: NSScreen.main?.backingScaleFactor ?? 2,
            representationTypes: .thumbnail
        )
        guard let representation = try? await QLThumbnailGenerator.shared.generateBestRepresentation(for: request) else {
            return nil
        }
        let image = representation.nsImage
        cache.setObject(image, forKey: key)
        return image
    }
}
