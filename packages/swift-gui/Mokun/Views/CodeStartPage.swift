import SwiftUI

/// The Code tab with no workspace open (`ChatDestination.codeStart`): a greeting, the chat composer with a
/// folder chip that says where the chat starts (its menu lists the recent folders). Sending opens the
/// folder as the code workspace and starts a chat there with the text and files. No system dialog opens unless
/// "Choose folder…" is pressed.
struct CodeStartPage: View {
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recents
    @State private var model = CodeStartModel()
    @State private var list = SessionListViewModel(listsAllProjects: true, treeKind: .code)
    @State private var codeModel = CodeWorkspaceModel()
    @State private var configured = false

    private var recentPaths: [String] { recents.projects.map(\.path) }

    var body: some View {
        VStack(alignment: .leading, spacing: 28) {
            VStack(spacing: 10) {
                StartComposerBlock(target: target, greets: true)
                if let reason = model.sendDisabledReason {
                    Text(reason)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, 4)
                }
                if let error = model.error {
                    Text(error)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.warning)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, 4)
                }
            }
        }
        .frame(maxWidth: MokunTheme.composerMaxWidth, alignment: .leading)
        .padding(.horizontal, 28)
        .padding(.top, 120)
        .windowAxisCentered()
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .onAppear(perform: configure)
        .onChange(of: recentPaths) { _, paths in model.reloadRecents(paths) }
    }

    private var target: ComposerStartTarget {
        ComposerStartTarget(
            placeholder: model.folder.map { String(localized: "Start a chat in \($0.lastPathComponent)") }
                ?? String(localized: "Describe what to build, fix or explain"),
            disabledReason: model.sendDisabledReason,
            isBusy: model.isStarting,
            accessory: AnyView(
                CodeStartFolderMenu(folder: model.folder, items: model.chipItems, onChoose: model.choose, onBrowse: browse)
            ),
            offersWorktree: model.folder != nil,
            chooseFolder: browse,
            start: { await start($0) }
        )
    }

    private func configure() {
        guard !configured else { return }
        configured = true
        let seed = appState.takeCodeStartSeed()
        model.configure(preferred: [seed?.folderPath, appState.lastCodeWorkspacePath, recentPaths.first], recentPaths: recentPaths)
        if let draft = seed?.draft, !draft.isEmpty { appState.pendingComposerPrefill = draft }
    }

    /// The one place a dialog opens from this page.
    private func browse() {
        guard let url = MokunFolderPicker.choose(message: String(localized: "Choose a project folder")) else { return }
        model.choose(url)
    }

    private func start(_ request: ComposerStartRequest) async -> Bool {
        let actions = CodeWorkspaceActions(
            apiService: apiService, appState: appState, runtimeManager: runtimeManager, recents: recents, model: codeModel
        )
        return await model.send(request) { folder, request in
            runtimeManager.errorMessage = nil
            guard await actions.startChat(
                inRoot: folder.path, list: list, firstMessage: request.text, request: request
            ) else {
                let reason = runtimeManager.errorMessage
                runtimeManager.errorMessage = nil
                throw CodeStartFailure(
                    message: reason ?? String(localized: "Could not start a chat in “\(folder.lastPathComponent)”.")
                )
            }
        }
    }
}

/// The folder chip (a `MokunChip` in a menu): the chosen folder's name (its path is the tooltip); the menu lists the recent folders and
/// "Choose folder…". With no folder it reads "Choose folder…".
struct CodeStartFolderMenu: View {
    let folder: URL?
    let items: [CodeStartChipItem]
    let onChoose: (URL) -> Void
    let onBrowse: () -> Void

    var body: some View {
        Menu {
            Section {
                ForEach(items.folders, id: \.url.path) { entry in
                    Button { onChoose(entry.url) } label: {
                        if entry.isCurrent {
                            Label(entry.url.lastPathComponent, systemImage: "checkmark")
                        } else {
                            Text(entry.url.lastPathComponent)
                        }
                    }
                }
            }
            Section {
                Button("Choose folder…", action: onBrowse)
            }
        } label: {
            MokunChip(tone: folder == nil ? .accent : .neutral, systemImage: "folder") {
                Text(folder?.lastPathComponent ?? String(localized: "Choose folder…"))
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .frame(maxWidth: 260, alignment: .leading)
                Image(systemName: "chevron.down")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                    .accessibilityHidden(true)
            }
        }
        .menuStyle(.button)
        .buttonStyle(.plain)
        .menuIndicator(.hidden)
        .fixedSize()
        .help(folder.map { CodeStartPaths.abbreviated($0.path) } ?? String(localized: "Choose the folder this chat works in"))
        .accessibilityLabel(folder.map { String(localized: "Folder: \($0.lastPathComponent)") } ?? String(localized: "Choose folder…"))
    }
}

enum CodeStartPaths {
    /// `/Users/alice/Developer/seedling` as `~/Developer/seedling`.
    static func abbreviated(_ path: String) -> String {
        (path as NSString).abbreviatingWithTildeInPath
    }
}
