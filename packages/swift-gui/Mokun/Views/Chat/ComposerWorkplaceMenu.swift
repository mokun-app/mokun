import SwiftUI

/// Where each new chat will work, held by its composer until the first message: absent is the project folder,
/// a value is a worktree of its own on that branch (empty: the runtime names it).
struct ComposerWorkplacePicks: Equatable {
    /// The start page, which has no chat yet.
    static let startPage = ""

    private var branches: [String: String] = [:]

    subscript(chat: String) -> String? {
        get { branches[chat] }
        set { branches[chat] = newValue }
    }
}

/// The new chat's place of work: "Project folder" or "New worktree", with the branch name beside the latter.
struct ComposerWorkplaceMenu: View {
    /// Nil is the project folder; else the wanted branch name, empty for one the runtime proposes.
    @Binding var worktreeBranch: String?
    /// The project folder's git state; nil where it is not known yet.
    let projectGit: GitStripSnapshot?

    @State private var isMenuOpen = false

    private var usesWorktree: Bool { worktreeBranch != nil }

    var body: some View {
        HStack(spacing: 6) {
            Button { isMenuOpen.toggle() } label: {
                MokunChip(systemImage: usesWorktree ? "arrow.triangle.branch" : "folder") {
                    Text(usesWorktree ? LocalizedStringKey("New worktree") : LocalizedStringKey("Project folder"))
                        .lineLimit(1)
                    Image(systemName: "chevron.down")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                        .accessibilityHidden(true)
                }
            }
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.control))
            .help("Where this chat works")
            .accessibilityLabel("Where this chat works")
            .accessibilityValue(usesWorktree ? Text("New worktree") : Text("Project folder"))
            .popover(isPresented: $isMenuOpen, arrowEdge: .top) { menu }

            if usesWorktree {
                TextField("Branch name (optional)", text: Binding(
                    get: { worktreeBranch ?? "" }, set: { worktreeBranch = $0 }
                ))
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.caption))
                .frame(width: 170)
                .padding(.horizontal, 8)
                .frame(height: MokunControlSize.compactIcon)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                        .stroke(MokunTheme.borderSoft, lineWidth: 1)
                )
            }
        }
        .fixedSize()
    }

    private var menu: some View {
        ComposerPopoverScaffold(width: 380) {
            VStack(alignment: .leading, spacing: 2) {
                ComposerMenuRow(
                    icon: "folder", title: String(localized: "Project folder"),
                    subtitle: projectGit?.branch.map { String(localized: "Changes your files directly, on \($0)") }
                        ?? String(localized: "Changes your files directly"),
                    isActive: !usesWorktree
                ) { pick(nil) }
                ComposerMenuRow(
                    icon: "arrow.triangle.branch", title: String(localized: "New worktree"),
                    subtitle: Self.worktreeHelp(uncommittedFiles: projectGit?.changedFiles ?? 0),
                    subtitleLines: 4,
                    isActive: usesWorktree
                ) { pick(worktreeBranch ?? "") }
            }
        }
    }

    /// A worktree starts from the last commit, so what is not committed yet is missing there.
    static func worktreeHelp(uncommittedFiles: Int) -> String {
        uncommittedFiles > 0
            ? String(localized: "Starts from your last commit, on a branch of its own. \(uncommittedFiles) uncommitted files stay in the project folder")
            : String(localized: "Starts from your last commit, on a branch of its own. Your files stay as they are")
    }

    private func pick(_ branch: String?) {
        worktreeBranch = branch
        isMenuOpen = false
    }
}

extension ChatInputView {
    /// The chat the pick belongs to; nil where a chat has its place already, or none to choose.
    private var workplaceChat: String? {
        if let composerStart { return composerStart.worktreeSource.map { _ in ComposerWorkplacePicks.startPage } }
        guard appState.surfaceMode == .code, composerProfile != .design, editingMessageId == nil,
              apiService.workspace.gitStrip != nil, let scope = apiService.scope, scope.workingCopyRoot == nil,
              apiService.transcriptFacts.messageCount == 0
        else { return nil }
        return scope.sessionId
    }

    /// The git state of the folder a worktree would start from. A start page may show another folder than the attached one.
    private var worktreeSourceGit: GitStripSnapshot? {
        let strip = apiService.workspace.gitStrip
        guard let source = composerStart?.worktreeSource else { return strip }
        return strip?.root == source ? strip : nil
    }

    /// The branch of the worktree this chat starts in; nil for the project folder.
    var pickedWorktreeBranch: String? { workplaceChat.flatMap { viewModel.workplaces[$0] } }

    /// First in the context strip: the start page's own chip and the new chat's place of work.
    var leadingContext: AnyView? {
        guard let chat = workplaceChat else { return composerStart?.accessory }
        let picks = Bindable(viewModel).workplaces
        return AnyView(HStack(spacing: 6) {
            if let accessory = composerStart?.accessory { accessory }
            ComposerWorkplaceMenu(
                worktreeBranch: Binding(get: { picks.wrappedValue[chat] }, set: { picks.wrappedValue[chat] = $0 }),
                projectGit: worktreeSourceGit
            )
        })
    }
}
