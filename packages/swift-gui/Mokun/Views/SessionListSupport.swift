// Views/SessionListSupport.swift
import MokunGUIKit
import SwiftUI

enum SessionListMetrics {
    /// A chat row is one line, a step taller than the nav rows above the list.
    static let rowHeight: CGFloat = SidebarMetrics.rowHeight
    static let rowCornerRadius: CGFloat = SidebarMetrics.rowCornerRadius
}

/// Relative day names ("Today", "Heute", "昨日") and the short date come from CLDR in
/// the UI language, so no label needs a catalog entry of its own.
func makeSessionListDateFormatter(locale: Locale) -> DateFormatter {
    let f = DateFormatter()
    f.locale = locale
    f.dateStyle = .short
    f.timeStyle = .none
    f.doesRelativeDateFormatting = true
    f.formattingContext = .standalone
    return f
}

let sessionListDateFormatter = makeSessionListDateFormatter(locale: UiFormattingLocale.current())

/// "Today" / "Yesterday" / short date — the sidebar rows and the ⌘K palette.
func sidebarSessionDateLabel(for date: Date, formatter: DateFormatter = sessionListDateFormatter) -> String {
    formatter.string(from: date)
}

/// The full last-activity date of a row's tooltip and accessibility value ("Today at 14:05", "12 Mar 2026 at 09:30"),
/// in the UI language through the system formatter.
func sessionActivityDateLabel(for date: Date, formatter: DateFormatter = sessionActivityDateFormatter) -> String {
    formatter.string(from: date)
}

let sessionActivityDateFormatter: DateFormatter = {
    let f = makeSessionListDateFormatter(locale: UiFormattingLocale.current())
    f.dateStyle = .medium
    f.timeStyle = .short
    return f
}()

// MARK: - Session List Row

/// What a project home's chat row says besides the title (`SessionListRow.homeDetail`).
struct SessionRowHomeDetail: Equatable {
    /// A muted line under the title; nil leaves the row one line.
    var subtitle: String?
    /// Files of the project this chat made; 0 says nothing.
    var fileCount = 0
    var dateText: String
    /// Code: the chat's git branch, a quiet detail before the date.
    var branch: String?
}

struct SessionListRow: View {
    let session: SessionSummary
    let isSelected: Bool
    /// From the runtime's `sessionActivity` — rendered, never re-derived.
    var status: SessionRowStatus = .idle
    /// The run completed in the background and the chat was not opened since (runtime `unseenCompletions`): a blue dot.
    var isDone = false
    /// A project home's chat list: how long ago the chat was last active, before the status mark.
    var ageText: String? = nil
    /// Set: the project home's two-line row (title over a muted line, file count and date on the right).
    var homeDetail: SessionRowHomeDetail? = nil
    let isRenaming: Bool
    @Binding var renameText: String
    let onTap: () -> Void
    let onRenameCommit: () -> Void
    let onRenameCancel: () -> Void
    let onRenameStart: () -> Void
    let onDelete: () -> Void
    /// Filing actions (runtime-owned archive / pin); nil hides the menu item.
    var onTogglePin: (() -> Void)? = nil
    var onToggleArchive: (() -> Void)? = nil
    /// "Move to project…" (Chat tab, where chats belong to projects); nil hides the menu item.
    var onMoveToProject: (() -> Void)? = nil
    /// "Make an automation from this chat"; nil hides the menu item.
    var onMakeAgent: (() -> Void)? = nil
    /// Offered for a chat with its own worktree (runtime `worktreePath`); nil hides the item.
    var onDiscardWorktree: (() -> Void)? = nil

    @Environment(\.sidebarRowLead) private var lead
    @FocusState private var renameFocused: Bool
    @State private var isHovered = false

    private var displayTitle: String {
        SessionListCatalog.displayTitle(for: session)
    }

    var body: some View {
        Group {
            if isRenaming {
                renameField
            } else {
                Button(action: onTap) { line }
                    .buttonStyle(.plain)
                    .accessibilityLabel(displayTitle)
                    .accessibilityValue(accessibilityValue)
                    .help(tooltip)
                    .accessibilityHint("Open chat")
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                    .background(SidebarRowBackground(
                        cornerRadius: SessionListMetrics.rowCornerRadius,
                        isSelected: isSelected,
                        hoverFill: isHovered ? MokunTheme.panelBackground.opacity(MokunOpacity.strong) : .clear
                    ))
                    .onHover { hovering in withAnimation(MokunMotion.quick) { isHovered = hovering } }
                    .mokunContextMenu { contextMenu }
            }
        }
    }

    /// The sidebar row's one tooltip: the title and when the chat was last active (the project home shows its date).
    private var tooltip: String { homeDetail == nil ? displayTitle + "\n" + activityDate : "" }

    private var activityDate: String { sessionActivityDateLabel(for: session.updatedDate) }

    private var accessibilityValue: String {
        [session.isPinned ? String(localized: "Pinned") : "", status.accessibilityValue, activityDate]
            .filter { !$0.isEmpty }.joined(separator: ", ")
    }

    @ViewBuilder
    private var line: some View {
        if let homeDetail { homeLine(homeDetail) } else { sidebarLine }
    }

    private func homeLine(_ detail: SessionRowHomeDetail) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(displayTitle)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                if let subtitle = detail.subtitle {
                    Text(verbatim: subtitle)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            if detail.fileCount > 0 {
                Text("\(detail.fileCount) files")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .fixedSize()
            }
            if let branch = detail.branch {
                Text(verbatim: branch)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            Text(verbatim: detail.dateText)
                .font(MokunType.chrome(MokunType.caption).monospacedDigit())
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .frame(minWidth: 44, alignment: .trailing)
            if session.isPinned { SidebarPinMark() }
            SessionRowStatusMark(status: status, isDone: isDone && !isSelected)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .frame(minHeight: SessionListMetrics.rowHeight)
        .contentShape(Rectangle())
    }

    private var sidebarLine: some View {
        HStack(spacing: 6) {
            if session.origin != nil {
                Image(systemName: "bolt.fill")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityLabel("Automation run")
            }
            Text(displayTitle)
                .font(MokunType.chrome(MokunType.body, weight: isSelected ? .semibold : .regular))
                .lineLimit(1)
                .foregroundStyle(isSelected || isHovered ? MokunTheme.ink : MokunTheme.inkSecondary)
                .layoutPriority(1)
            if let note = AgentRunRow.note(origin: session.origin, status: status) {
                Text(note.text)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(note.tone == .danger ? MokunTheme.danger : MokunTheme.inkMuted)
                    .lineLimit(1)
                    .fixedSize()
                    .layoutPriority(2)
            }
            Spacer(minLength: 8)
            if SessionWorktreeDiscardPolicy.isOffered(for: session) {
                Image(systemName: "arrow.triangle.branch")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .help(session.gitBranch.map { String(localized: "Branch \($0)") } ?? "")
                    .accessibilityLabel("Works in its own worktree")
            }
            if let ageText {
                Text(ageText)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .fixedSize()
            }
            if session.isPinned { SidebarPinMark() }
            SessionRowStatusMark(status: status, isDone: isDone && !isSelected)
        }
        .padding(.leading, lead)
        .padding(.trailing, SidebarMetrics.navRowPadding)
        .frame(height: SessionListMetrics.rowHeight)
        .contentShape(Rectangle())
    }

    private var renameField: some View {
        HStack(spacing: 8) {
            TextField("Rename…", text: $renameText)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.label, weight: .medium))
                .padding(.horizontal, 10)
                .frame(height: SessionListMetrics.rowHeight)
                .background(
                    MokunTheme.panelBackground,
                    in: RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
                .focused($renameFocused)
                .onSubmit { onRenameCommit() }
                .onExitCommand { onRenameCancel() }

            MokunToolbarButton(systemImage: "checkmark", help: "Save name", isActive: true, action: onRenameCommit)
        }
        .padding(.horizontal, 8)
        .mokunFocusOnAppear { renameFocused = true }
    }

    @ViewBuilder
    private var contextMenu: some View {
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

/// Trailing status of a sidebar row, one dot: a quiet breathing grey while running,
/// apricot while the chat waits on the user, blue once a run finished; a
/// warning mark after a failure.
struct SessionRowStatusMark: View {
    let status: SessionRowStatus
    var isDone = false

    /// The dot a status draws: a running chat breathes quietly, a chat waiting on the user ripples to draw the eye.
    static func dotStyle(for status: SessionRowStatus) -> MokunPulseDot.Style? {
        switch status {
        case .running: return .breathing
        case .needsApproval, .needsInput: return .ripple
        case .idle, .failed: return nil
        }
    }

    var body: some View {
        switch status {
        case .idle:
            if isDone {
                MokunPulseDot(tint: MokunTheme.tintBlue, pulsing: false)
                    .help("Finished")
                    .mokunStatus(.done)
            }
        case .running:
            MokunPulseDot(tint: MokunTheme.inkMuted, style: Self.dotStyle(for: status) ?? .breathing)
                .help("Still generating a response")
        case .needsApproval:
            MokunPulseDot(tint: MokunTheme.accentFill, style: Self.dotStyle(for: status) ?? .ripple)
                .help("Waiting for your approval")
        case .needsInput:
            MokunPulseDot(tint: MokunTheme.accentFill, style: Self.dotStyle(for: status) ?? .ripple)
                .help("Waiting for your answer")
        case .failed(let error):
            Image(systemName: "exclamationmark.triangle.fill")
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                .help(error)
                .mokunStatus(.failed)
        }
    }
}

extension String {
    func repairMojibakeIfNeeded() -> String {
        // Common UTF-8-as-Latin1 artifacts: "Whatâ€™s", "JÃ¼rgen", etc.
        // Only rewrite when telltale sequences are present to avoid touching
        // already-correct user text.
        let markers = ["Ã", "â€"]
        guard markers.contains(where: { contains($0) }) else { return self }
        guard let latin1Data = data(using: .isoLatin1),
              let decoded = String(data: latin1Data, encoding: .utf8),
              !decoded.isEmpty else {
            return self
        }
        return decoded
    }
}

/// What every session list shares: rows recompute on the two triggers that can
/// change them, the list reloads on connection, folder, focus and disk changes.
/// The sidebar's list and the Design tree's chats both wear it.
struct SessionListWiring: ViewModifier {
    let viewModel: SessionListViewModel
    /// False while the list is not on screen (no design open): nothing loads.
    var isActive = true

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    func body(content: Content) -> some View {
        content
            .task(id: isActive) {
                guard isActive else { return }
                viewModel.recomputeRows(apiService: apiService)
                viewModel.scheduleLoadSessions(apiService: apiService, force: false)
            }
            // The two triggers that can change what the sidebar shows. Everything
            // else the live bus publishes (tokens, streaming text, tool steps) leaves
            // the catalog identical and must not cost a sort or a transcript scan.
            .onChange(of: viewModel.catalogInputs(apiService: apiService)) { _, _ in recompute() }
            .onChange(of: viewModel.sessions) { _, _ in recompute() }
            .onChange(of: viewModel.projects) { _, _ in recompute() }
            .onChange(of: viewModel.codeWorkspaces) { _, _ in recompute() }
            .onChange(of: apiService.isConnected) { _, connected in
                guard isActive else { return }
                viewModel.handleConnectionChange(apiService: apiService, connected: connected)
                viewModel.recomputeRows(apiService: apiService)
            }
            .onChange(of: apiService.scope?.workspaceRoot) { oldRoot, newRoot in
                // The Chat tree lists every project: focusing a chat of another project changes nothing in it.
                guard isActive, !viewModel.listsAllProjects, oldRoot != newRoot else { return }
                viewModel.handleWorkspaceRootChange(apiService: apiService)
                viewModel.recomputeRows(apiService: apiService)
            }
            .onChange(of: apiService.displayedSessionId) { oldId, newId in
                guard isActive, let id = newId else { return }
                appState.selectedSessionId = id
                if oldId != nil { appState.dismissModal() } // the first chat after a connect is no switch
                // Selection must not invent recency — only refresh metadata/titles.
                viewModel.scheduleLoadSessions(apiService: apiService, force: true)
            }
            // The live row's recency/count comes from `catalogInputs` (recompute
            // above), and a disk write arrives as `sessionListUpdated` — a refresh
            // per message count only re-ran the list RPC for the chat already on
            // screen.
            .onChange(of: apiService.sessionListUpdateCount) { _, _ in
                guard isActive else { return }
                viewModel.scheduleLoadSessions(apiService: apiService, force: true)
            }
            .onDisappear { viewModel.cancelPendingWork() }
    }

    private func recompute() {
        if isActive { viewModel.recomputeRows(apiService: apiService) }
    }
}

/// "Delete Conversation?" for the list view model's candidate: the sidebar and a project home's chat list ask
/// the same question. A chat with files asks with the list of them (`ChatDeleteFilesModel`).
struct SessionDeleteAlertHost: ViewModifier {
    @Bindable var viewModel: SessionListViewModel
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var files = ChatDeleteFilesModel()

    func body(content: Content) -> some View {
        content
            .onChange(of: viewModel.showDeleteAlert) { _, isShown in
                if isShown, let candidate = viewModel.deleteCandidate {
                    files.load(sessionId: candidate.id, provider: apiService)
                } else {
                    files.reset()
                }
            }
            .mokunAlert(
                "Delete Conversation?", action: .sessionDelete,
                isPresented: Binding(get: { viewModel.showDeleteAlert && files.phase == .plain }, set: { viewModel.showDeleteAlert = $0 }),
                presenting: viewModel.deleteCandidate
            ) { candidate in
                Button("Delete", role: .destructive) { viewModel.performDelete(candidate, apiService: apiService, appState: appState) }
                Button("Cancel", role: .cancel) {}
            } message: { candidate in
                Text("\"\(SessionListCatalog.displayTitle(for: candidate))\" will be permanently deleted.")
            }
            .mokunSheet(isPresented: Binding(get: { viewModel.showDeleteAlert && files.phase == .sheet }, set: { viewModel.showDeleteAlert = $0 })) {
                if let candidate = viewModel.deleteCandidate {
                    ChatDeleteSheet(
                        chatTitle: SessionListCatalog.displayTitle(for: candidate),
                        model: files,
                        sessionId: candidate.id,
                        dismiss: { viewModel.showDeleteAlert = false },
                        onDelete: { viewModel.performDelete(candidate, apiService: apiService, appState: appState) }
                    )
                }
            }
    }
}
