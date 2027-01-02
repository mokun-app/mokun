import MokunGUIKit
import SwiftUI

/// What went wrong with an undo or a discard, above the files.
struct ChangesFailure: View {
    let text: String
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        Text(text)
            .font(MokunType.chatCaption(fontSize, weight: .medium))
            .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
            .padding(.horizontal, 4)
    }
}

/// One changed file as a card: a header that folds it, its actions, its diffs while open.
struct ChangedFileCard<Actions: View>: View {
    let path: String
    let previews: [ToolDiffPreviewData]
    let chat: String?
    /// An undone file has no diff left to show, so it offers no expansion.
    var isUndone = false
    /// Said instead of the usual line when there is no diff to show.
    var emptyNote: LocalizedStringResource?
    @Binding var isExpanded: Bool
    @ViewBuilder let actions: () -> Actions
    @Environment(\.chatFontSize) private var fontSize
    @Environment(ChangesReviewStore.self) private var changes

    private var name: String { (path as NSString).lastPathComponent }
    private var directory: String {
        let dir = (path as NSString).deletingLastPathComponent
        return dir.isEmpty ? "" : dir + "/"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                fold
                actions()
            }
            .padding(12)

            if isExpanded && !isUndone {
                VStack(alignment: .leading, spacing: 8) {
                    if previews.isEmpty {
                        Text(emptyNote ?? "Binary or untracked file without textual diff.")
                            .font(MokunType.chatCaption(fontSize))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    ForEach(previews) { preview in
                        ToolDiffPreview(preview: preview, showsChromeHeader: false, showsLayoutToggle: false)
                    }
                }
                .environment(\.changeCommenting, chat.map { ChangeCommenting(store: changes, chat: $0, path: path) })
                .padding(.horizontal, 12)
                .padding(.bottom, 12)
                .transition(.opacity)
            }
        }
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(isUndone ? MokunOpacity.dimmed : MokunOpacity.nearSolid))
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed), lineWidth: 0.8)
        )
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous))
    }

    private var fold: some View {
        Button { isExpanded.toggle() } label: {
            HStack(spacing: 8) {
                Image(systemName: "chevron.right")
                    .font(MokunType.glyph(MokunIconSize.control, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .rotationEffect(.degrees(isExpanded ? 90 : 0))
                    .frame(width: 12)
                    .opacity(isUndone ? 0 : 1)
                    .accessibilityHidden(true)
                Image(systemName: WorkspaceFileTreeBuilder.fileIcon(for: name))
                    .font(MokunType.glyph(MokunIconSize.control, weight: .semibold))
                    .foregroundStyle(FileKindTint.color(forFileName: name))
                    .frame(width: 18)
                    .accessibilityHidden(true)
                title
                Spacer(minLength: 8)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.row))
        .disabled(isUndone)
        .accessibilityLabel(path)
        .accessibilityValue(isExpanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
    }

    private var title: some View {
        HStack(spacing: 6) {
            Text(name)
                .font(MokunType.chatCaption(fontSize, weight: .semibold))
                .foregroundStyle(isUndone ? MokunTheme.inkMuted : MokunTheme.ink)
                .strikethrough(isUndone, color: MokunTheme.inkMuted)
                .lineLimit(1)
            if !directory.isEmpty {
                Text(directory)
                    .font(MokunType.chatCaption(fontSize))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.head)
            }
        }
    }
}

/// A word in a card's header that does something with its file.
private struct ChangedFileAction: View {
    let title: String
    var tint = MokunTheme.accent
    let action: () -> Void
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        Button(title, action: action)
            .buttonStyle(.plain)
            .font(MokunType.chatCaption(fontSize, weight: .medium))
            .foregroundStyle(tint)
    }
}

/// A file an answer changed: undone and redone against the turn's checkpoint.
struct AnswerFileCard: View {
    let file: TurnFilesChangedFile
    let chat: String?
    @Bindable var applyModel: DiffApplyViewModel
    @Binding var isExpanded: Bool
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(WorkspaceEditorStore.self) private var editorStore

    private var isReverted: Bool { applyModel.revertedPaths.contains(file.path) }
    private var isPending: Bool { applyModel.pendingPath == file.path }

    var body: some View {
        ChangedFileCard(
            path: file.path, previews: applyModel.previews(for: file.path), chat: chat ?? "",
            isUndone: isReverted, isExpanded: $isExpanded
        ) {
            if isReverted {
                Text(applyModel.stateOfGone(file.path))
                    .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                if !applyModel.discardedPaths.contains(file.path) { redoButton }
            } else {
                DiffStatBadges(additions: file.additions, deletions: file.deletions)
                if appState.surfaceMode.capabilities.showsCodeTools { openButton }
                if applyModel.hasCheckpoint { undoButton }
            }
        }
    }

    private var redoButton: some View {
        ChangedFileAction(title: isPending ? String(localized: "Redoing…") : String(localized: "Redo")) {
            applyModel.put(.redo, file: file, apiService: apiService)
        }
        .disabled(applyModel.pendingPath != nil)
        .help("Put the undone change back.")
        .accessibilityLabel("Redo changes to \(file.displayName)")
    }

    private var undoButton: some View {
        ChangedFileAction(
            title: isPending ? String(localized: "Undoing…") : String(localized: "Undo"),
            tint: MokunTheme.danger.opacity(MokunOpacity.nearSolid)
        ) {
            applyModel.put(.undo, file: file, apiService: apiService)
        }
        .disabled(applyModel.pendingPath != nil)
        .help("Restore this file to its state before the turn — the conversation stays.")
        .accessibilityLabel("Undo changes to \(file.displayName)")
    }

    private var openButton: some View {
        ChangedFileAction(title: String(localized: "Open")) {
            _ = applyModel.openInEditor(
                filePath: file.path,
                workspaceRoot: apiService.scope?.filesRoot,
                editorStore: editorStore
            )
        }
        .help("Open this file in the Mokun editor")
        .accessibilityLabel("Open \(file.displayName) in editor")
    }
}

extension View {
    /// Asks which of the run's files are no longer changed: when shown, and after each discard.
    func loadsUndoneFiles(_ model: DiffApplyViewModel) -> some View { modifier(UndoneFilesLoading(model: model)) }
}

private struct UndoneFilesLoading: ViewModifier {
    let model: DiffApplyViewModel
    @Environment(MokunAPIService.self) private var apiService

    func body(content: Content) -> some View {
        content.task(id: "\(model.checkpointRunId ?? "") \(UndoneFiles.shared.discards)") {
            await model.loadUndoneFiles(apiService: apiService)
        }
    }
}

/// Everything not committed yet, the asked-for file in view.
struct UncommittedChanges: View {
    let chat: String?
    let expanded: (String) -> Binding<Bool>
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(ChangesReviewStore.self) private var changes

    var body: some View {
        let focus = changes.shownUncommitted(in: chat)
        WorkspaceChangesContent {
            ScrollViewReader { proxy in
                ScrollView {
                    UncommittedFileCards(chat: chat ?? "", expanded: expanded)
                        .padding(ChangesPanel.inset)
                }
                .onChange(of: focus, initial: true) {
                    guard let path = focus?.path else { return }
                    expanded(path).wrappedValue = true
                    withAnimation(MokunMotion.standard) { proxy.scrollTo(path, anchor: .top) }
                }
            }
        }
        .followsWorkspaceChanges(appState.shownFiles(of: apiService.scope)?.root)
        .discardsWorkspaceChanges()
    }
}

struct UncommittedFileCards: View {
    /// The chat its comments go to; nil where none is beside the files.
    let chat: String?
    let expanded: (String) -> Binding<Bool>
    @Environment(WorkspaceChangesModel.self) private var model

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 8) {
            if let failure = model.actionError { ChangesFailure(text: failure) }
            ForEach(model.files) { file in
                UncommittedFileCard(file: file, chat: chat, isExpanded: expanded(file.path)).id(file.path)
            }
        }
    }
}

/// An uncommitted file: discarded whole or by the hunk, against the last commit.
private struct UncommittedFileCard: View {
    let file: DiffFile
    let chat: String?
    @Binding var isExpanded: Bool
    @Environment(WorkspaceChangesModel.self) private var model
    @Environment(WorkspaceEditorStore.self) private var editorStore

    var body: some View {
        ChangedFileCard(
            path: file.path, previews: file.preview.map { [$0] } ?? [], chat: chat, isExpanded: $isExpanded
        ) {
            DiffStatBadges(additions: file.insertions, deletions: file.deletions)
            MokunToolbarButton(systemImage: "doc.on.doc", help: "Copy patch") {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(file.patch, forType: .string)
            }
            ChangedFileAction(title: String(localized: "Open")) {
                guard let root = model.workspaceRoot else { return }
                editorStore.openFile(workspaceRoot: root, relativePath: file.path)
            }
            .help("Open this file in the Mokun editor")
            .accessibilityLabel("Open \(file.fileName) in editor")
            ChangedFileAction(title: String(localized: "Discard"), tint: MokunTheme.danger.opacity(MokunOpacity.nearSolid)) {
                model.pendingDiscard = .file(file)
            }
            .help("Discard file")
            .accessibilityLabel("Discard changes to \(file.fileName)")
        }
        .environment(\.diffHunkDiscard, file.isUntracked ? nil : DiffHunkDiscard { hunk in
            guard let index = file.preview?.hunks.firstIndex(where: { $0.id == hunk.id }) else { return }
            model.pendingDiscard = .hunk(file: file, index: index)
        })
    }
}
