import MokunGUIKit
import SwiftUI

/// One chat in the drawer or the Archive page: one line of title, quiet time, activity badge. A tap opens it on the main
/// screen; swipes, context menu and the delete confirmation follow `ChatRowPolicy`.
struct ChatRow: View {
    let session: SessionSummary
    /// The recents list mixes projects and code, so each row carries its origin's glyph; a project's own page does not.
    var showsOrigin = false
    /// The list holds rows with an origin glyph: rows without one keep its slot empty, so every title starts on one edge.
    var reservesGlyph = false
    /// Only the Archive page swipes rows: in the drawer a sideways drag moves the drawer itself.
    var swipes = false
    @EnvironmentObject private var api: CompanionAPI
    @Environment(\.chatShell) private var shell
    @State private var renaming = false
    @State private var renameText = ""
    @State private var confirmingDelete = false

    var body: some View {
        Button {
            Haptics.selection()
            shell.openChat(session)
        } label: {
            HStack(spacing: DrawerMetrics.glyphSpacing) {
                // The origin glyph sits on the destinations' glyph edge, the title on their label edge.
                if showsOrigin, ChatRowOrigin.of(session) != .none {
                    ChatOriginGlyph(origin: ChatRowOrigin.of(session))
                } else if reservesGlyph {
                    Color.clear.frame(width: DrawerMetrics.glyph, height: 1).accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                    Text(session.displayTitle)
                        .companionFont(CompanionTheme.chrome(DrawerMetrics.titleSize, weight: isCurrent ? .semibold : .regular))
                        .foregroundStyle(isCurrent ? CompanionTheme.ink : CompanionTheme.inkSecondary)
                        .lineLimit(1)
                    if session.isUnavailable {
                        Text(SessionSummary.folderUnavailableText(host: HostKind.current.name))
                            .companionFont(CompanionTheme.chrome(CompanionType.caption))
                            .foregroundStyle(CompanionTheme.inkMuted)
                            .lineLimit(2)
                    }
                }
                .layoutPriority(1)
                Spacer(minLength: CompanionSpace.s8)
                if session.updatedAt != nil {
                    Text(ChatAge.text(for: session.updatedDate))
                        .monospacedDigit()
                        .companionFont(CompanionTheme.chrome(CompanionType.caption))
                        .foregroundStyle(CompanionTheme.railInk)
                        .lineLimit(1)
                        .fixedSize()
                }
                if session.isPinned, !session.isArchived {
                    Image(systemName: "pin")
                        .companionFont(CompanionTheme.chrome(CompanionIconSize.caption))
                        .foregroundStyle(CompanionTheme.railInk)
                        .accessibilityLabel("Pinned")
                }
                SessionActivityBadge(indicator: api.state.activity(for: session.id)?.indicator)
            }
            .padding(.vertical, DrawerMetrics.rowPadding)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .drawerRow(selected: isCurrent)
        .swipeActions(edge: .leading, allowsFullSwipe: false) {
            ForEach(swipes ? ChatRowPolicy.leadingSwipe(for: session) : [], id: \.self) { actionButton($0) }
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            ForEach(swipes ? ChatRowPolicy.trailingSwipe(for: session) : [], id: \.self) { actionButton($0) }
        }
        .contextMenu {
            ForEach(ChatRowPolicy.contextMenu(for: session), id: \.self) { actionButton($0) }
        }
        .alert("Rename chat", isPresented: $renaming) {
            TextField("Title", text: $renameText)
            Button("Save") {
                let title = renameText.trimmingCharacters(in: .whitespaces)
                guard !title.isEmpty else { return }
                Haptics.success()
                Task { await api.renameSession(id: session.id, title: title) }
            }
            Button("Cancel", role: .cancel) {}
        }
        .confirmationDialog("Delete chat?", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                Haptics.warning()
                Task { await api.deleteSession(id: session.id) }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This removes the chat for good.")
        }
    }

    private var isCurrent: Bool { shell.currentSessionId == session.id }

    private func actionButton(_ action: ChatRowAction) -> some View {
        Button(role: action == .delete ? .destructive : nil) {
            perform(action)
        } label: {
            Label(Self.title(action), systemImage: Self.symbol(action))
        }
        .tint(action == .pin || action == .unpin ? CompanionTheme.inkSecondary : nil)
    }

    private func perform(_ action: ChatRowAction) {
        if action.requiresConfirmation {
            confirmingDelete = true
            return
        }
        Haptics.selection()
        switch action {
        case .pin, .unpin:
            Task { await api.setSessionPinned(id: session.id, pinned: action == .pin) }
        case .archive, .restore:
            Task { await api.setSessionArchived(id: session.id, archived: action == .archive) }
        case .rename:
            renameText = session.title ?? ""
            renaming = true
        case .delete:
            break
        }
    }

    private static func title(_ action: ChatRowAction) -> String {
        switch action {
        case .pin: return String(localized: "Pin")
        case .unpin: return String(localized: "Unpin")
        case .archive: return String(localized: "Archive")
        case .restore: return String(localized: "Restore")
        case .rename: return String(localized: "Rename")
        case .delete: return String(localized: "Delete")
        }
    }

    private static func symbol(_ action: ChatRowAction) -> String {
        switch action {
        case .pin: return "pin"
        case .unpin: return "pin.slash"
        case .archive: return "archivebox"
        case .restore: return "tray.and.arrow.up"
        case .rename: return "pencil"
        case .delete: return "trash"
        }
    }
}

/// The glyph in front of a recents row: the code symbol, or the project's own symbol in its colour.
private struct ChatOriginGlyph: View {
    let origin: ChatRowOrigin

    var body: some View {
        Group {
            switch origin {
            case .code:
                Image(systemName: "chevron.left.forwardslash.chevron.right")
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .accessibilityLabel("Code chat")
            case .project(let name, let icon, let color):
                Image(systemName: ProjectAppearance.symbol(icon))
                    .foregroundStyle(ProjectAppearance.color(color))
                    .accessibilityLabel(name ?? String(localized: "Project"))
            case .none:
                EmptyView()
            }
        }
        .companionFont(CompanionTheme.chrome(CompanionIconSize.control, weight: .medium))
        .frame(width: DrawerMetrics.glyph)
    }
}

/// A section title ("Chats", "Projects") as the first row of its section, so the gap above it is ours, not the
/// list's: the existing small label in inkMuted.
struct ChatGroupHeaderRow: View {
    let title: String

    var body: some View {
        Text(title)
            .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
            .foregroundStyle(CompanionTheme.inkMuted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
            .drawerRow(top: DrawerMetrics.sectionGap, bottom: CompanionSpace.s4)
    }
}
