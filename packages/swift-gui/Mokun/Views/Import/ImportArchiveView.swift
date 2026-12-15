// Views/Import/ImportArchiveView.swift
// "Your export, read on this Mac": what an export file holds, which projects and chats come
// along, and whether Mokun may learn from them. Nothing is saved before the button at the end.

import SwiftUI

struct ImportArchiveView: View {
    @Bindable var model: ImportFlowModel

    @Environment(MokunAPIService.self) private var apiService

    private var app: ImportApp { model.preview?.app ?? .other }

    var body: some View {
        if let preview = model.preview {
            VStack(alignment: .leading, spacing: 24) {
                Text("Your \(app.displayName) export, read on this Mac")
                    .mokunText(.displayTitle)
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityAddTraits(.isHeader)
                ImportFailureNotice(text: model.failure)
                fileRow(preview)
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: 16) {
                        leftColumn(preview).frame(maxWidth: .infinity)
                        rightColumn(preview).frame(maxWidth: .infinity)
                    }
                    VStack(spacing: 16) {
                        leftColumn(preview)
                        rightColumn(preview)
                    }
                }
                footer(preview)
            }
        }
    }

    // MARK: - File

    private func fileRow(_ preview: ImportPreview) -> some View {
        ImportCard {
            HStack(spacing: 12) {
                MokunSymbolImage(name: "checkmark.circle.fill", pointSize: MokunIconSize.large, weight: .regular)
                    .foregroundStyle(MokunTheme.success)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: model.paths.map { ($0 as NSString).lastPathComponent }.joined(separator: ", "))
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(2)
                    Text(ImportCountText.archiveLine(preview))
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    if let leftOut = ImportCountText.leftOutLine(preview) {
                        Text(verbatim: leftOut)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                Spacer(minLength: 8)
                Button(action: addFile) {
                    ImportBusyLabel(title: String(localized: "Add another file"), isBusy: model.isWorking)
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                .disabled(model.isWorking)
            }
        }
    }

    private func addFile() {
        let picked = ImportFilePicker.choose()
        guard !picked.isEmpty else { return }
        Task { await model.readArchive(adding: picked, apiService: apiService) }
    }

    // MARK: - Projects and chats

    private func leftColumn(_ preview: ImportPreview) -> some View {
        VStack(spacing: 16) {
            if !preview.projects.isEmpty { projectsCard(preview) }
            if model.hasLooseChats { chatsCard(preview) }
        }
    }

    private func projectsCard(_ preview: ImportPreview) -> some View {
        ImportCard(spacing: 10) {
            Text("Projects")
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            if preview.projects.contains(where: { $0.nameFromChat == true }) {
                Text("The \(app.displayName) export does not include project names. Mokun uses the title of each project’s latest chat; you can rename the projects after the import.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ForEach(preview.projects) { project in
                Toggle(isOn: projectBinding(project.id)) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: project.name)
                            .font(MokunType.chrome(MokunType.body, weight: .medium))
                            .foregroundStyle(MokunTheme.ink)
                        Text(ImportCountText.projectLine(project))
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkSecondary)
                    }
                }
                .toggleStyle(.mokunCheckbox)
            }
        }
    }

    private func projectBinding(_ id: String) -> Binding<Bool> {
        Binding(
            get: { model.draft.selectedProjectIds.contains(id) },
            set: { on in
                if on { model.draft.selectedProjectIds.insert(id) } else { model.draft.selectedProjectIds.remove(id) }
            }
        )
    }

    private func chatsCard(_ preview: ImportPreview) -> some View {
        let count = preview.looseConversations.count
        return ImportCard(spacing: 10) {
            Text(preview.projects.isEmpty
                 ? String(localized: "Where should the \(count) chats go?", comment: "Import archive: question about the chats that belong to no project")
                 : String(localized: "Where should the other \(count) chats go?", comment: "Import archive: question about the chats outside the projects"))
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            ImportRadioRow(
                title: String(localized: "In the sidebar, in a folder called Imported. Read-only, marked \(app.displayName); continue any of them as a new chat."),
                isSelected: model.chatChoice == .sidebar
            ) { model.chatChoice = .sidebar }
            ImportRadioRow(
                title: String(localized: "Only searchable. Out of sight; Mokun looks things up in them when you ask."),
                isSelected: model.chatChoice == .searchable
            ) { model.chatChoice = .searchable }
            ImportRadioRow(
                title: String(localized: "Leave them out"),
                isSelected: model.chatChoice == .leaveOut
            ) { model.chatChoice = .leaveOut }
        }
    }

    // MARK: - Learning, instructions, waiting

    private func rightColumn(_ preview: ImportPreview) -> some View {
        VStack(spacing: 16) {
            if model.asksToLearn, let option = model.learnOption(apiService: apiService) { learnCard(option) }
            if let instructions = preview.customInstructions { instructionsCard(instructions) }
            waitingCard
        }
    }

    private func learnCard(_ option: ImportLearnOption) -> some View {
        ImportCard(spacing: 10) {
            Text("Learn about you from these chats?")
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text("Mokun reads them in the background and suggests memories for you to review.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
            ImportRadioRow(title: option.label, isSelected: model.learnAnswer == .yes) { model.learnAnswer = .yes }
            ImportRadioRow(title: String(localized: "No", comment: "Import archive: do not learn from the chats"), isSelected: model.learnAnswer == .no) {
                model.learnAnswer = .no
            }
        }
    }

    private func instructionsCard(_ text: String) -> some View {
        ImportCard(spacing: 8) {
            Text("Custom instructions")
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text(verbatim: text)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(8)
                .textSelection(.enabled)
            Text("Goes to How you want answers, which you see in the review.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
        }
    }

    private var waitingCard: some View {
        ImportCard(spacing: 8) {
            Text("Still waiting for an export?")
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text("ChatGPT emails it, which can take up to 7 days; Claude's link works for 24 hours. Finish setup now and import it later from Settings › Memory & search.")
                .modifier(ImportCardText())
        }
    }

    // MARK: - Footer

    private func footer(_ preview: ImportPreview) -> some View {
        let projectCount = preview.projects.filter { model.draft.selectedProjectIds.contains($0.id) }.count
        let title = projectCount > 0
            ? String(localized: "Import \(projectCount) projects and the chats", comment: "Import archive: commits the picked projects and the chats")
            : String(localized: "Import the chats", comment: "Import archive: commits the chats alone")
        return VStack(alignment: .leading, spacing: 12) {
            OnboardingFootnote(
                systemImage: "lock",
                text: String(localized: "Nothing is saved until you continue. One click in Settings undoes the whole import.")
            )
            HStack(spacing: 12) {
                Button("Back") { model.restart() }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .large))
                Spacer()
                Button { Task { await model.continueFromArchive(apiService: apiService) } } label: {
                    ImportBusyLabel(title: title, isBusy: model.isWorking)
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .large))
                .disabled(model.isWorking || !model.archiveIsAnswered(apiService: apiService))
            }
        }
    }
}
