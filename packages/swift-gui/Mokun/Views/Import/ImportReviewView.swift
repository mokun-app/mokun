// Views/Import/ImportReviewView.swift
// "Here is what Mokun would keep": the proposed profile on the left, the memories on the right,
// everything editable or droppable before anything is stored.

import SwiftUI

struct ImportReviewView: View {
    @Bindable var model: ImportFlowModel

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            OnboardingStepHeader(
                title: String(localized: "Here is what Mokun would keep"),
                subtitle: String(localized: "A short profile it reads in every chat, and memories it looks up only when they matter. Untick anything, or click to edit.")
            )
            ImportFailureNotice(text: model.failure)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 16) {
                    profileColumn.frame(minWidth: 320, idealWidth: 360, maxWidth: 400)
                    ImportReviewMemories(model: model).frame(maxWidth: .infinity)
                }
                VStack(spacing: 16) {
                    profileColumn
                    ImportReviewMemories(model: model)
                }
            }
            footer
        }
    }

    // MARK: - Profile

    private var profileColumn: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Your profile")
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityAddTraits(.isHeader)
                Text("Read in every chat")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            SettingsCard {
                // Stacked like "About you": the review column is too narrow for a settings row's fixed field.
                VStack(alignment: .leading, spacing: 8) {
                    Text("What Mokun calls you")
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                    TextField(
                        String(localized: "Your first name", comment: "Placeholder of the preferred-name field"),
                        text: Binding(
                            get: { model.draft.preferredName },
                            set: { model.draft.preferredName = PersonalizationValues.clampedName($0) }
                        )
                    )
                    .settingsTextFieldChrome()
                }
                PersonalizationTextArea(
                    title: String(localized: "About you", comment: "Import review: the profile text"),
                    placeholder: "",
                    text: $model.draft.aboutUser,
                    starters: []
                )
                if !model.draft.responseInstructions.isEmpty {
                    PersonalizationTextArea(
                        title: String(localized: "How you want answers", comment: "Import review: the profile's response instructions"),
                        placeholder: "",
                        text: $model.draft.responseInstructions,
                        starters: []
                    )
                }
            }
            styleChips
            foundProjects
        }
    }

    @ViewBuilder
    private var styleChips: some View {
        let chips = model.draft.chips
        if !chips.isEmpty {
            ImportCard(spacing: 8) {
                Text("How you like answers")
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                FlowLayout(spacing: 6) {
                    ForEach(chips) { chip in
                        MokunChip(tone: .accent, onRemove: { model.draft.remove(chip) }) { Text(chip.label) }
                    }
                }
                Text("Sets the next step's style choices for you.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
    }

    /// Projects a pasted list named; an archive picks its projects on its own screen.
    @ViewBuilder
    private var foundProjects: some View {
        if !model.cameFromArchive, !model.draft.projects.isEmpty {
            let projects = model.draft.projects
            ImportCard(spacing: 8) {
                Text(projects.count == 1 ? String(localized: "A project it found") : String(localized: "Projects it found"))
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                ForEach(projects) { project in
                    Toggle(isOn: projectBinding(project.id)) {
                        Text("\(project.name) becomes a Mokun project; its memory goes there instead of your general chats.")
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .toggleStyle(.mokunCheckbox)
                }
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

    // MARK: - Footer

    private var keepTitle: String {
        let count = model.keptCount
        return model.draft.hasProfile
            ? String(localized: "Keep profile and \(count) memories", comment: "Import review: commits the profile and the ticked memories")
            : String(localized: "Keep \(count) memories", comment: "Import review: commits the ticked memories")
    }

    private var keepsNothing: Bool {
        model.keptCount == 0 && !model.draft.hasProfile && model.draft.selectedProjectIds.isEmpty && !model.cameFromArchive
    }

    private var footer: some View {
        VStack(alignment: .leading, spacing: 12) {
            if model.preview?.sorted == false {
                OnboardingFootnote(
                    systemImage: "info.circle",
                    text: String(localized: "Not sorted yet: no model answered. Mokun keeps the lines as written.")
                )
            }
            if model.asksToRememberGeneralChats(apiService: apiService) {
                Toggle(isOn: $model.draft.rememberGeneralChats) {
                    Text("Remember new things from general chats too")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.ink)
                }
                .toggleStyle(.mokunCheckbox)
            }
            HStack(spacing: 12) {
                Button("Import more") { model.restart() }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .large))
                Spacer()
                Button { Task { await model.commit(apiService: apiService) } } label: {
                    ImportBusyLabel(title: keepTitle, isBusy: model.isWorking)
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .large))
                .disabled(model.isWorking || keepsNothing)
            }
        }
    }
}
