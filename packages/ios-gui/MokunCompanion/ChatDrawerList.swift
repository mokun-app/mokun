import SwiftUI

/// One navigation row of the drawer: an icon, the label and, when something waits for the user, the accent dot.
struct DrawerNavRow: View {
    let title: String
    let systemImage: String
    var needsYou = false
    /// Extra space below the row, to set it apart from the destinations under it.
    var bottomGap = CompanionSpace.s0
    /// The primary row ("New chat") wears the apricot plus circle, like the Mac sidebar.
    var isPrimary = false
    let action: () -> Void

    @ScaledMetric(relativeTo: .body) private var glyphSide: CGFloat = DrawerMetrics.glyph
    @ScaledMetric(relativeTo: .body) private var primarySide: CGFloat = DrawerMetrics.primaryGlyph

    var body: some View {
        Button {
            Haptics.selection()
            action()
        } label: {
            HStack(spacing: DrawerMetrics.glyphSpacing) {
                glyph
                    .frame(width: glyphSide, height: glyphSide)
                    .accessibilityHidden(true)
                Text(title)
                    .companionFont(CompanionTheme.chrome(DrawerMetrics.titleSize))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(1)
                Spacer(minLength: CompanionSpace.s0)
                if needsYou {
                    Circle()
                        .fill(CompanionTheme.accent)
                        .frame(width: CompanionIconSize.statusDot, height: CompanionIconSize.statusDot)
                        .accessibilityLabel("Waiting for you")
                }
            }
            .padding(.vertical, DrawerMetrics.navPadding)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .drawerRow(bottom: bottomGap)
    }

    /// Every glyph sits in the same square at the same weight, so folder, bolt and pencil read as one size.
    @ViewBuilder private var glyph: some View {
        if isPrimary {
            Image(systemName: "plus")
                .companionFont(CompanionTheme.chrome(CompanionIconSize.toolbar, weight: .bold))
                .foregroundStyle(CompanionTheme.onAccent)
                // Larger than the glyph slot it sits in, so the label stays in line with the rows below.
                .frame(width: primarySide, height: primarySide)
                .background(CompanionAccentFill(shape: Circle()))
        } else {
            Image(systemName: systemImage)
                .companionFont(CompanionTheme.chrome(DrawerMetrics.glyphFont, weight: .regular))
                .foregroundStyle(CompanionTheme.ink)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

/// The footer of a chat list: a quiet link to the archived chats, there only when the list holds some (no count).
struct DrawerArchiveRow: View {
    @Environment(\.chatShell) private var shell

    var body: some View {
        Button {
            Haptics.selection()
            shell.present(.archive)
        } label: {
            HStack(spacing: CompanionSpace.s8) {
                Text("Archive")
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.inkMuted)
                Spacer(minLength: CompanionSpace.s0)
            }
            .padding(.vertical, DrawerMetrics.rowPadding)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .drawerRow(top: DrawerMetrics.groupGap)
    }
}

/// The drawer's one set of sizes, so the rows of every drawer page sit on one grid. Sized to the phone's
/// own sidebars: content about 24 pt in from the edge, rows about 54 pt tall, titles a step over body.
enum DrawerMetrics {
    /// A row's title: a step over body, so the drawer reads as roomy as the phone's own sidebars. @provenance design
    static let titleSize: CGFloat = 18
    /// Leading and trailing edge of a row's content.
    static let inset = CompanionSpace.s24
    /// How far the open chat's raised card sits in from the drawer's edges.
    static let fillInset = CompanionSpace.s12
    /// Vertical padding of a text row; a title line plus this gives a 54 pt row.
    static let rowPadding = CompanionSpace.s16
    /// Vertical padding of a navigation row around its glyph square (54 pt with the square).
    static let navPadding = CompanionSpace.s16
    /// The side of a navigation row's glyph square.
    static let glyph = CompanionIconSize.prominent
    /// The "New chat" plus circle: a step larger, so the primary action reads first.
    static let primaryGlyph = CompanionIconSize.display
    /// A navigation row's symbol size inside that square.
    static let glyphFont = CompanionIconSize.large
    /// Glyph to title.
    static let glyphSpacing = CompanionSpace.s14
    /// Space above a later date group's header.
    static let groupGap = CompanionSpace.s24
    /// Space above a section title ("Chats", "Projects"): clearly more than between rows.
    static let sectionGap = CompanionSpace.s20
    /// Space under "New chat", setting the primary action apart from the destinations.
    static let primaryGap = CompanionSpace.s8
}

/// The open chat's highlight: the Mac sidebar's raised card (panel fill, soft border, raised shadow), inset
/// from the drawer's edges; nothing for other rows.
private struct DrawerRowFill: View {
    let selected: Bool

    var body: some View {
        if selected {
            let shape = RoundedRectangle(cornerRadius: CompanionRadius.panel, style: .continuous)
            shape.fill(CompanionTheme.panelBackground)
                .overlay(shape.strokeBorder(CompanionTheme.borderSoft, lineWidth: 1))
                .companionElevation(.raised)
                .padding(.horizontal, DrawerMetrics.fillInset)
        } else {
            Color.clear
        }
    }
}

extension View {
    /// A drawer row's frame: the shared content inset, no separator, the raised card when it is the open chat.
    func drawerRow(selected: Bool = false, top: CGFloat = CompanionSpace.s0, bottom: CGFloat = CompanionSpace.s0) -> some View {
        listRowBackground(DrawerRowFill(selected: selected))
            .listRowSeparator(.hidden)
            .listRowInsets(EdgeInsets(top: top, leading: DrawerMetrics.inset, bottom: bottom, trailing: DrawerMetrics.inset))
    }

    /// The drawer's list: plain rows on the sidebar tone, compact section spacing.
    func drawerList() -> some View {
        listStyle(.plain)
            .listSectionSpacing(.compact)
            .environment(\.defaultMinListRowHeight, CompanionSpace.s0)
            .scrollContentBackground(.hidden)
    }
}

/// The drawer's first page: New chat, Automations, Projects, Code (when the Mac offers code chats), Library and
/// Designs (when it has some) as rows to their pages, then the recent chats of every project as one run, each with its origin's glyph,
/// and a quiet Archive row when any chat is archived.
struct DrawerChatList: View {
    /// Opens the projects page.
    let onProjects: () -> Void
    /// Opens the Code page (the repos).
    let onCode: () -> Void
    @EnvironmentObject private var api: CompanionAPI
    @EnvironmentObject private var catalog: CodeCatalog
    @Environment(\.chatShell) private var shell

    var body: some View {
        let layout = ChatsListLayout.make(sessions: api.sessions, scope: .recents)
        let designs = DesignListing.summaries(
            catalog: api.projectCatalog ?? [], folderNames: api.designFolderNames, designChats: api.designChats)
        List {
            Section {
                DrawerNavRow(title: String(localized: "New chat"), systemImage: "plus", bottomGap: DrawerMetrics.primaryGap) { shell.newChat(nil) }
                DrawerNavRow(
                    title: String(localized: "Automations"), systemImage: "bolt",
                    needsYou: (api.state.agentsStatus?.waiting.count ?? 0) > 0
                ) { shell.present(.automations) }
                if showsProjects {
                    DrawerNavRow(title: String(localized: "Projects"), systemImage: "folder", action: onProjects)
                }
                if catalog.reply.showsInDrawer {
                    DrawerNavRow(title: String(localized: "Code"), systemImage: "chevron.left.forwardslash.chevron.right", action: onCode)
                }
                DrawerNavRow(title: String(localized: "Library"), systemImage: "books.vertical") {
                    shell.present(.library)
                }
                if !designs.isEmpty {
                    DrawerNavRow(title: String(localized: "Designs"), systemImage: "square.on.square.dashed") {
                        shell.present(.designs)
                    }
                }
            }
            if !layout.rows.isEmpty {
                Section {
                    ChatGroupHeaderRow(title: String(localized: "Chats"))
                    ForEach(layout.rows) { ChatRow(session: $0, showsOrigin: true, reservesGlyph: anyOrigin(layout)) }
                }
            }
            if layout.showsArchiveRow { DrawerArchiveRow() }
        }
        .drawerList()
        .refreshable { await api.refreshSessions() }
    }

    private func anyOrigin(_ layout: ChatsListLayout) -> Bool {
        layout.rows.contains { ChatRowOrigin.of($0) != .none }
    }

    /// The projects page has something to show: a project, an archived one, or the New project row.
    private var showsProjects: Bool {
        !api.projects.isEmpty || !api.archivedProjects.isEmpty || CompanionTier.allows("createChatProject", on: api.surface)
    }
}
