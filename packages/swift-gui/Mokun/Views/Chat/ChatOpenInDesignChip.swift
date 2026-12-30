import SwiftUI

/// The one dialog behind every "Open in Design" (a chat page, the Canvas, a file card, the code
/// workspace, its explorer): the folder choice and the confirmed hand-off to the Design tab. The
/// runtime copies the page and starts the design's first chat; nothing navigates until the user
/// confirms. A design that already came from the same source is offered instead of a duplicate.
struct OpenInDesignPanel: View {
    let request: OpenInDesignRequest
    /// The panel is finished: opened, or cancelled.
    let onDone: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recentProjects

    @State private var flow = OpenInDesignFlow()
    @State private var isCreatingFolder = false
    @State private var folderError: String?

    private var title: String { String(localized: "Open “\(request.name)” in Design") }

    var body: some View {
        SettingsSheetScaffold(systemImage: MokunAction.designOpen.symbol, title: title, minWidth: 420, minHeight: 320) {
            content
        } footer: {
            Spacer()
            Button("Cancel", action: onDone)
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
                .disabled(flow.isOpening)
            openControls
        }
        .interactiveDismissDisabled(flow.isOpening)
    }

    @ViewBuilder
    private var content: some View {
        OpenInDesignFolderList(folderId: $flow.folderId, isCreating: $isCreatingFolder, error: $folderError)
            .disabled(flow.isOpening)
        if flow.existing != nil {
            Text("“\(request.name)” is already in a design.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        if let message = flow.error ?? folderError {
            Text(message)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder
    private var openControls: some View {
        if flow.isOpening { MokunSpinner() }
        if let existing = flow.existing {
            Button("Create another") { confirm(duplicate: true) }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(flow.isOpening || isCreatingFolder)
            Button("Open the existing design") { show(existing) }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
                .disabled(flow.isOpening)
        } else {
            Button(MokunAction.designOpen.label) { confirm(duplicate: false) }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
                .disabled(flow.isOpening || isCreatingFolder)
        }
    }

    private func confirm(duplicate: Bool) {
        folderError = nil
        Task {
            let failure = request.failureText
            guard let design = await flow.open(
                request, duplicate: duplicate, using: apiService,
                readBack: { try await chatProjects.reloadedDesign(id: $0, failure: failure) }
            ) else { return }
            show(design)
        }
    }

    private func show(_ design: ChatProject) {
        onDone()
        store.showOpenedDesign(
            design, appState: appState, runtimeManager: runtimeManager,
            recentProjects: recentProjects, chatProjects: chatProjects
        )
    }
}

/// The folders a page can open into, plus "New project…": the name field
/// creates the folder through the project owner and selects it.
private struct OpenInDesignFolderList: View {
    @Binding var folderId: String?
    @Binding var isCreating: Bool
    @Binding var error: String?

    @Environment(ChatProjectStore.self) private var chatProjects
    @State private var isNaming = false
    @State private var name = ""
    @FocusState private var nameFocused: Bool

    private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(DesignFolderMoveTarget.targets(folders: chatProjects.designFolders, currentFolderId: nil)) { target in
                ComposerPickerRow(
                    selected: target.folderId == folderId,
                    icon: target.folderId == nil ? "tray" : "folder",
                    title: target.folder?.name ?? String(localized: "No project"),
                    subtitle: target.folderId == nil ? String(localized: "A loose design") : nil
                ) { folderId = target.folderId }
            }
            if isNaming {
                nameField
            } else {
                ComposerPickerRow(selected: false, icon: "folder.badge.plus", title: String(localized: "New project…")) {
                    isNaming = true
                }
            }
        }
    }

    private var nameField: some View {
        VStack(alignment: .trailing, spacing: 6) {
            TextField("Name", text: $name)
                .mokunTextFieldChrome(height: MokunControlSize.compactIcon)
                .focused($nameFocused)
                .onSubmit(create)
                .onExitCommand(perform: cancel)
                .accessibilityLabel("Name")
                .mokunFocusOnAppear { nameFocused = true }
            HStack(spacing: 6) {
                Button("Cancel", role: .cancel, action: cancel)
                    .buttonStyle(MokunSecondaryButtonStyle())
                Button("Create", action: create)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .disabled(trimmed.isEmpty)
            }
            .mokunActionRow()
        }
        .padding(.horizontal, 8)
        .padding(.top, 4)
        .disabled(isCreating)
    }

    private func cancel() {
        isNaming = false
        name = ""
    }

    private func create() {
        guard !trimmed.isEmpty, !isCreating else { return }
        let named = trimmed
        isCreating = true
        error = nil
        Task {
            defer { isCreating = false }
            do {
                folderId = try await chatProjects.createDesignFolder(name: named).id
                cancel()
            } catch {
                self.error = String(localized: "Could not create the project: \(DesignFailure.text(error))")
            }
        }
    }
}
