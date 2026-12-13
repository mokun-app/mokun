import SwiftUI

/// The "Working folder" row of a project home's Settings › General: the one folder every chat of the project may
/// read and write, with the way to choose or remove it. Choosing asks the index confirmation first; a refusal of
/// the runtime is shown under the row in its words.
struct ProjectWorkingFolderRow: View {
    let project: ChatProject

    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChatProjectStore.self) private var chatProjects
    @State private var model = ProjectWorkingFolderModel()
    @State private var folderConfirm = FolderIndexConfirmationModel()

    private var folder: ChatProjectWorkingFolder? { project.workingFolder }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            SettingsRow(
                title: String(localized: "Working folder"),
                detail: String(localized: "Every chat in this project can read and write there. A chat can still pick its own folder.")
            ) {
                VStack(alignment: .trailing, spacing: 8) {
                    summary
                    HStack(spacing: 8) {
                        if let folder {
                            Button("Reveal in Finder") {
                                NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: folder.path)])
                            }
                            .buttonStyle(MokunSecondaryButtonStyle())
                        }
                        Button("Choose…", action: choose)
                            .buttonStyle(MokunSecondaryButtonStyle())
                        if folder != nil {
                            Button("Remove", action: remove)
                                .buttonStyle(MokunSecondaryButtonStyle())
                        }
                    }
                    .disabled(model.isWorking)
                }
            }
            if let refusal = model.refusal {
                Text(verbatim: refusal)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .folderIndexConfirmation(folderConfirm)
    }

    @ViewBuilder
    private var summary: some View {
        if let folder {
            Text(verbatim: KnowledgeIndexPresentation.abbreviate(folder.path, home: NSHomeDirectory()))
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
                .truncationMode(.middle)
                .frame(maxWidth: SettingsMetrics.fieldWidth, alignment: .trailing)
                .help(folder.path)
        }
    }

    private func choose() {
        guard let url = MokunFolderPicker.choose(
            message: String(localized: "Choose a folder every chat in this project can read and write"),
            prompt: String(localized: "Open", comment: "Folder picker: confirm button")
        ) else { return }
        let accessed = url.startAccessingSecurityScopedResource()
        Task {
            defer { if accessed { url.stopAccessingSecurityScopedResource() } }
            await model.choose(
                url,
                projectId: project.id,
                port: apiService,
                confirm: { [folderConfirm, apiService] path in await folderConfirm.confirm(path: path, planner: apiService) },
                refresh: { [chatProjects] in await chatProjects.refresh() }
            )
        }
    }

    private func remove() {
        Task {
            await model.clear(projectId: project.id, port: apiService, refresh: { [chatProjects] in await chatProjects.refresh() })
        }
    }
}
