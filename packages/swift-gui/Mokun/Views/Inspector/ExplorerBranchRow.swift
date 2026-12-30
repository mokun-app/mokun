import SwiftUI

/// The branch whose files the tree shows. A chat in its own worktree gets the branch as a menu (merge, discard);
/// one in the project folder has nothing to do here, so its branch is plain text.
struct ExplorerBranchRow: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var merge = SessionWorktreeMergeModel()
    @State private var discard = SessionWorktreeDiscardModel()
    @State private var isMenuOpen = false

    private var sessionId: String? { apiService.displayedSessionId }

    private var isRunning: Bool { apiService.chromeState?.generating == true }

    var body: some View {
        if let branch = apiService.workspace.gitStrip?.branch?.nilIfEmpty {
            Group {
                if let worktree = apiService.scope?.workingCopyRoot {
                    menuButton(branch, worktree: worktree)
                } else {
                    Text(verbatim: branch)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                        .help("Branch \(branch)")
                        .accessibilityLabel("Branch \(branch)")
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.top, 8)
        }
    }

    private func menuButton(_ branch: String, worktree: String) -> some View {
        Button { isMenuOpen.toggle() } label: {
            HStack(spacing: 6) {
                MokunSymbolImage(name: "arrow.triangle.branch", pointSize: MokunIconSize.inline, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .accessibilityHidden(true)
                Text(verbatim: branch)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Image(systemName: "chevron.down")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: MokunControlSize.miniIcon)
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.control))
        .help("Branch \(branch)")
        .accessibilityLabel("Branch \(branch)")
        .accessibilityValue(isMenuOpen ? Text("Expanded") : Text("Collapsed"))
        .popover(isPresented: $isMenuOpen, arrowEdge: .bottom) { menu(branch, worktree: worktree) }
        .task(id: isMenuOpen) {
            if isMenuOpen, let sessionId { await merge.load(sessionId: sessionId, git: apiService) }
        }
        .modifier(SessionWorktreeMergeDialog(model: merge, sessionId: sessionId))
        .modifier(SessionWorktreeDiscardDialogs(model: discard) { apiService.invalidateSessionsCache() })
    }

    private func menu(_ branch: String, worktree: String) -> some View {
        ComposerPopoverScaffold(width: 300) {
            VStack(alignment: .leading, spacing: 2) {
                if let info = merge.info {
                    ComposerMenuRow(
                        icon: "arrow.triangle.merge",
                        title: String(localized: "Merge into \(info.base)…"),
                        subtitle: isRunning ? SessionWorktreeDiscardPolicy.runningText : SessionWorktreeMergeModel.summary(info)
                    ) {
                        isMenuOpen = false
                        Task { await merge.begin(git: apiService) }
                    }
                    .disabled(isRunning || !info.hasWork)
                }
                ComposerMenuRow(
                    icon: "trash",
                    title: String(localized: "Discard worktree…"),
                    subtitle: isRunning && merge.info == nil ? SessionWorktreeDiscardPolicy.runningText : nil,
                    isDestructive: true
                ) {
                    isMenuOpen = false
                    discard.begin(summary(branch: branch, worktree: worktree))
                }
                .disabled(isRunning)
            }
        }
    }

    /// The open chat as the discard flow names it.
    private func summary(branch: String, worktree: String) -> SessionSummary {
        SessionSummary(
            id: sessionId ?? "", title: nil, updatedAt: SessionSummary.nowMillis, messageCount: nil,
            projectName: nil, workspaceRoot: apiService.scope?.workspaceRoot, gitBranch: branch, worktreePath: worktree
        )
    }
}
