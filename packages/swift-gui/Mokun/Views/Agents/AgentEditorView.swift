// Agents/AgentEditorView.swift
// The agent editor: Name / When it runs / What it does / Allowed when unattended / When it finishes.
// Layout only; AgentEditorModel owns the form and the runs.

import SwiftUI

struct AgentEditorView: View {
    @Bindable var model: AgentEditorModel
    let catalogGroups: [ProviderModelGroup]
    let onBack: () -> Void
    /// Nil for an agent that is not saved yet or cannot be deleted.
    let onDelete: (() -> Void)?

    @State private var triggerTarget: AgentTriggerTarget?
    @State private var focusesInstruction = false
    @FocusState private var focusedField: Field?
    @State private var focusesCommand = false
    @State private var confirmsLeaving = false
    @State private var confirmsReload = false
    /// Width of the page column; the test run sits beside the cards from 860 pt.
    @State private var contentWidth: CGFloat = 0

    private enum Field { case title, handle }
    private enum Anchor { case name, when, what }

    private var locked: Bool { model.isReadOnly }

    var body: some View {
        ScrollViewReader { proxy in
            page(proxy)
                .onChange(of: model.permissions.revealToken) { _, _ in
                    withAnimation(MokunMotion.standard) { proxy.scrollTo(AgentPermissionEditor.anchor, anchor: .top) }
                }
        }
    }

    private func page(_ proxy: ScrollViewProxy) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                AgentEditorHeader(model: model, onBack: requestBack) { fix($0, proxy) }
                if locked { importedNotice }
                if model.needsTrust { AgentTrustCard(model: model) }
                if model.saveConflict { conflictNotice }
                if let failure = model.failure, failure.kind != .scriptGrant { errorNotice(failure) }
                // Test run beside the cards when there is room, below them otherwise.
                if contentWidth >= 860 {
                    HStack(alignment: .top, spacing: 24) {
                        cards.frame(maxWidth: .infinity, alignment: .leading)
                        inspector.frame(width: 300)
                    }
                } else {
                    VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                        cards
                        inspector
                    }
                }
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { contentWidth = $0 }
            .frame(maxWidth: 1100, alignment: .leading)
            .padding(.horizontal, 28)
            .padding(.top, 40)
            .padding(.bottom, 48)
            .windowAxisCentered()
        }
        .scrollIndicators(.automatic)
        .safeAreaInset(edge: .bottom) { AgentGrantChangeBar(model: model) }
        .onAppear(perform: moveToPendingFocus)
        .mokunAlert("Discard unsaved changes?", action: .agentEditsDiscard, isPresented: $confirmsLeaving) {
            Button("Discard anyway", role: .destructive) { onBack() }
            Button("Keep editing", role: .cancel) {}
        } message: {
            Text("The automation you are editing has changes that are not saved.")
        }
        .mokunAlert("Discard unsaved changes?", action: .agentEditsDiscard, isPresented: $confirmsReload) {
            Button("Discard anyway", role: .destructive) { model.reloadFromDisk() }
            Button("Keep editing", role: .cancel) {}
        } message: {
            Text("The automation you are editing has changes that are not saved.")
        }
        .mokunSheet(item: $triggerTarget) { target in
            AgentTriggerSheet(initial: target.trigger, startsWith: target.startsWith) { trigger in
                switch target {
                case .new, .newOnce: model.addTrigger(trigger)
                case .edit(let index, _): model.replaceTrigger(at: index, with: trigger)
                }
            }
        }
    }

    private func requestBack() {
        if model.hasUnsavedChanges { confirmsLeaving = true } else { onBack() }
    }

    /// The hint beside Save: scroll to the field it names and put the cursor there.
    private func fix(_ problem: AgentDraftProblem, _ proxy: ScrollViewProxy) {
        let target: (AgentEditorFocus, Anchor)
        switch problem {
        case .name(let nameProblem): target = (nameProblem == .empty ? .title : .handle, .name)
        case .title: target = (.title, .name)
        case .instruction: target = (.instruction, .what)
        case .script: target = (.command, .what)
        case .folderMissing: target = (.trigger(index: model.firstIncompleteTriggerIndex), .when)
        }
        withAnimation(MokunMotion.standard) { proxy.scrollTo(target.1, anchor: .top) }
        model.focus = target.0
        moveToPendingFocus()
    }

    /// The describe card's "More…" and a template's missing piece move the editor once, when it appears.
    private func moveToPendingFocus() {
        if model.opensTriggerSheet {
            model.opensTriggerSheet = false
            triggerTarget = .new
        }
        guard let focus = model.focus else { return }
        model.focus = nil
        switch focus {
        case .instruction:
            focusesInstruction = false
            Task { @MainActor in focusesInstruction = true }
        case .title:
            Task { @MainActor in focusedField = .title }
        case .handle:
            Task { @MainActor in focusedField = .handle }
        case .command:
            // The flag goes off and on so a field that took the cursor before takes it again.
            focusesCommand = false
            Task { @MainActor in focusesCommand = true }
        case .trigger(let index):
            if let index, model.draft.triggers.indices.contains(index) {
                triggerTarget = .edit(index, model.draft.triggers[index])
            } else {
                triggerTarget = .newOnce
            }
        }
    }

    /// Test run and run history, beside the cards or below them.
    /// Headed like a settings section, so its first panel lines up with the first card beside it.
    private var inspector: some View {
        VStack(alignment: .leading, spacing: 8) {
            SettingsSectionHeader(title: String(localized: "Try it out"))
            VStack(alignment: .leading, spacing: 12) {
                if !locked { AgentTryItCard(model: model) }
                AgentTestRunPanel(model: model)
                AgentDryRunPanel(model: model)
                if model.draft.savedName != nil || locked { AgentCheckPanel(model: model) }
                if model.draft.savedName != nil { AgentRunsPanel(model: model) }
            }
        }
    }

    private var cards: some View {
        VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
            nameSection
                .environment(\.settingsPaneTitle, String(localized: "Name"))
                .id(Anchor.name)
            AgentWhenSection(model: model, target: $triggerTarget).id(Anchor.when)
            whatSection.id(Anchor.what)
            if !model.draft.usesScript { AgentSkillsSection(model: model) }
            if model.draft.offersFlow { AgentFlowSection(model: model) }
            AgentPermissionEditor(model: model)
            finishSection
            if let onDelete, !locked {
                settingsDangerZone {
                    SettingsRow(title: String(localized: "Delete this automation")) {
                        Button("Delete", action: onDelete)
                            .buttonStyle(MokunDangerButtonStyle())
                    }
                }
            }
        }
    }

    private var importedNotice: some View {
        MokunNoticeCard(tone: .info, title: String(localized: "Imported automation"),
            systemImage: "lock") {
            Text("This automation comes from another tool and is read-only. Copy it to Mokun to change it.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
        }
    }

    /// The file changed after the editor loaded it: nothing was written; the person picks which side wins.
    private var conflictNotice: some View {
        MokunNoticeCard(tone: .warning, title: String(localized: "This automation changed on disk"), systemImage: "exclamationmark.triangle", content: {
            Text("The file was changed after you opened it, by another window or by hand. Reload to take the file, or save anyway to replace it with this form.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
        }, trailing: {
            HStack(spacing: 8) {
                Button(MokunAction.pageReload.label) { if model.hasUnsavedChanges { confirmsReload = true } else { model.reloadFromDisk() } }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                Button("Save anyway") { model.saveAnyway() }
                    .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                    .disabled(!model.canSave)
            }
        })
    }

    private func errorNotice(_ failure: AgentEditorFailure) -> some View {
        MokunNoticeCard(tone: .danger, title: failure.title, systemImage: "exclamationmark.triangle", content: {
            Text(failure.message)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
        }, trailing: {
            Button("Dismiss") { model.dismissFailure() }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        })
    }

    // MARK: Name

    private var nameSection: some View {
        settingsSection(String(localized: "Name")) {
            SettingsRow(title: String(localized: "Title")) {
                TextField(String(localized: "Morning briefing"), text: Binding(
                    get: { model.draft.title },
                    set: { model.setTitle($0) }
                ))
                .mokunTextFieldChrome()
                .focused($focusedField, equals: .title)
                .frame(width: SettingsMetrics.fieldWidth)
                .disabled(locked)
            }
            SettingsRow(
                title: String(localized: "Handle"),
                detail: model.draft.isNew ? nameDetail : String(localized: "The handle stays fixed once saved.")
            ) {
                HStack(spacing: 6) {
                    Text(verbatim: "@")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
                    TextField("", text: Binding(
                        get: { model.draft.name },
                        set: { model.setName($0) }
                    ), prompt: Text(verbatim: "morning-briefing"))
                    .mokunTextFieldChrome()
                    .focused($focusedField, equals: .handle)
                    .frame(width: SettingsMetrics.fieldWidth - 24)
                    .disabled(locked || !model.draft.isNew)
                }
            }
            AgentHomeRows(model: model)
        }
    }

    private var nameDetail: String {
        if let problem = model.problem, case .name(let nameProblem) = problem, nameProblem != .empty {
            switch nameProblem {
            case .invalid: return String(localized: "Use letters, numbers, - and _ (up to 64 characters, starting with a letter or number).")
            case .reserved: return String(localized: "This handle is reserved for a built-in sub-agent.")
            case .taken:
                if let offer = model.nameOffer { return String(localized: "Another automation already uses this handle. Try @\(offer).") }
                return String(localized: "Another automation already uses this handle.")
            case .empty: break
            }
        }
        let handle = model.draft.name.isEmpty ? String(localized: "handle") : model.draft.name
        return String(localized: "Type @\(handle) in any chat to start it.")
    }

    // MARK: What

    private var whatSection: some View {
        settingsSection(
            String(localized: "What it does"),
            accessory: { AgentRunModePicker(model: model) }
        ) {
            if model.draft.usesScript {
                AgentScriptFields(model: model, focusRequest: focusesCommand)
                descriptionRow
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Instructions")
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                    AgentInstructionEditor(
                        text: $model.draft.prompt,
                        focusRequest: focusesInstruction,
                        placeholder: String(localized: "For example: Every morning, read the new messages in Team notes and list what needs an answer today.")
                    )
                        .disabled(locked)
                        .accessibilityLabel("Instructions")
                }
                descriptionRow
                SettingsRow(title: String(localized: "Model")) {
                    HStack(spacing: 8) {
                        AgentModelPickerButton(model: model, catalogGroups: catalogGroups)
                        if let capabilities = model.thinkingCapabilities, capabilities.controllable, !capabilities.levels.isEmpty {
                            AgentThinkingPickerButton(model: model, capabilities: capabilities)
                        }
                    }
                }
                if model.modelGated { settingsNote(String(localized: "Unattended runs wait their turn while another run or one of your chats uses this server.")) }
            }
            if model.modelWarning, !model.draft.usesScript {
                MokunNoticeCard(tone: .warning, title: String(localized: "This model may be busy"),
                    systemImage: "exclamationmark.triangle") {
                    Text("It runs on a server that handles one request at a time. A run in the background can make your own chats wait.")
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
                .settingsCardRole(.note)
            }
        }
    }

    private var descriptionRow: some View {
        SettingsRow(
            title: String(localized: "Short description"),
            detail: String(localized: "Optional. Taken from the first line of the instructions when empty.")
        ) {
            TextField("", text: $model.draft.description)
                .mokunTextFieldChrome()
                .frame(width: SettingsMetrics.fieldWidth + 80)
                .disabled(locked)
                .accessibilityLabel(String(localized: "Short description"))
        }
    }

    // MARK: When it finishes

    private var finishSection: some View {
        settingsSection(
            String(localized: "When it finishes")
        ) {
            SettingsRow(
                title: String(localized: "Notify me"),
                detail: model.notifyDefaultPending
                    ? String(localized: "The default depends on how the automation starts; it is set when you save.")
                    : model.effectiveNotifyMode.detail
            ) {
                SettingsMenuButton(
                    label: String(localized: "Notify me"),
                    selection: Binding(get: { model.effectiveNotifyMode }, set: { model.setNotifyMode($0) }),
                    options: AgentNotifyMode.allCases.map { SettingsSegmentOption(value: $0, label: $0.title) }
                )
                .disabled(locked)
            }
            settingsNote(String(localized: "Runs that wait for you or fail always notify."))
            AgentAfterwardsOptions(model: model)
            if model.hasLinkPermission {
                SettingsRow(
                    title: String(localized: "Links may start this automation"),
                    detail: String(localized: "A mokun:// link can run it without asking. Revoking makes the next link ask again.")
                ) {
                    Button("Stop allowing links") { model.revokeLinkPermission() }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            }
        }
    }
}
