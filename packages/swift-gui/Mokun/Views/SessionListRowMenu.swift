import SwiftUI

/// What a chat row offers besides opening it: on right-click, and behind "…" while the pointer is on the row.
extension SessionListRow {
    var actionsButton: some View {
        MokunMenuButton(content: { actionsMenu }) {
            MokunSymbolImage(name: "ellipsis", pointSize: MokunIconSize.control, weight: .semibold)
                .foregroundStyle(MokunTheme.inkSecondary)
                .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                .contentShape(Rectangle())
        }
        .help(String(localized: "Chat actions"))
        .accessibilityLabel(String(localized: "Chat actions"))
        .padding(.trailing, 2)
    }

    @ViewBuilder
    var actionsMenu: some View {
        Button {
            onRenameStart()
        } label: {
            Label("Rename", mokunSymbol: MokunSymbol.edit)
        }

        if let onTogglePin {
            Button(action: onTogglePin) {
                Label(session.isPinned ? String(localized: "Unpin") : String(localized: "Pin"), systemImage: session.isPinned ? "pin.slash" : "pin")
            }
        }

        if let onToggleArchive {
            Button(action: onToggleArchive) {
                Label("Archive", systemImage: "archivebox")
            }
        }

        if let onMoveToProject {
            Button(action: onMoveToProject) {
                Label("Move to project…", systemImage: "folder")
            }
        }

        if let onMakeAgent {
            Button(action: onMakeAgent) {
                Label("Make an automation from this chat", systemImage: "bolt")
            }
        }

        if let onDiscardWorktree, SessionWorktreeDiscardPolicy.isOffered(for: session) {
            let busy = SessionWorktreeDiscardPolicy.isBusy(status)
            Button(action: onDiscardWorktree) {
                Label("Discard worktree", systemImage: "folder.badge.minus")
            }
            .disabled(busy)
            .help(busy ? SessionWorktreeDiscardPolicy.runningText : "")
        }

        Divider()

        Button(role: .destructive) {
            onDelete()
        } label: {
            Label("Delete", systemImage: "trash")
        }
    }
}
