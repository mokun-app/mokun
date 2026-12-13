// Agents/AgentsPage.swift
// The Agents destination (Chat and Code tab): describe field, what waits for
// you, the agent list and starter templates. The editor replaces the list in
// place. Layout only; AgentsViewModel owns the state.

import SwiftUI

struct AgentsPage: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var viewModel: AgentsViewModel?

    var body: some View {
        Group {
            if let viewModel {
                AgentsPageContent(viewModel: viewModel)
            } else {
                Color.clear
            }
        }
        .onAppear {
            viewModel = appState.agentsViewModel(api: apiService)
        }
        .onDisappear { viewModel?.suspendPageReads() }
    }
}

struct AgentsPageContent: View {
    @Bindable var viewModel: AgentsViewModel
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(AgentsBackgroundModel.self) private var background: AgentsBackgroundModel?
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(LoginItemModel.self) private var loginItem: LoginItemModel?
    @Environment(ChatProjectStore.self) private var chatProjects

    /// The runtime the page talks to: the surface, and the chat project or code workspace it runs in.
    private var runtimeScope: String {
        "\(appState.surfaceMode.rawValue)|\(runtimeManager.currentWorkspace?.path ?? "")"
    }

    private var deleteTitle: String {
        viewModel.deleteCandidate.map { String(localized: "Delete \($0.title)?") } ?? ""
    }

    var body: some View {
        Group {
            if let editor = viewModel.editor {
                AgentEditorView(
                    model: editor,
                    catalogGroups: catalogGroups,
                    onBack: { viewModel.closeEditor() },
                    onDelete: deleteAction(for: editor)
                )
            } else {
                overview
            }
        }
        .onAppear(perform: configure)
        .onDisappear { appState.navigationGuard.unregister(owner: viewModel) }
        .mokunAlert("Discard unsaved changes?", action: .agentEditsDiscard, isPresented: Binding(
            get: { appState.navigationGuard.isAsking },
            set: { if !$0 { appState.navigationGuard.cancel() } }
        )) {
            Button("Discard anyway", role: .destructive) { appState.navigationGuard.confirm() }
            Button("Keep editing", role: .cancel) {}
        } message: {
            Text("The automation you are editing has changes that are not saved.")
        }
        .onChange(of: apiService.currentState?.agentsStatus) { _, status in
            viewModel.applyStatus(status)
        }
        .onChange(of: appState.agentsIntent) { _, intent in consume(intent) }
        .onChange(of: chatProjects.chatTabProjects) { _, _ in refreshHomes() }
        .onChange(of: runtimeScope) { _, scope in
            viewModel.follow(scope: scope, triggersEditable: appState.surfaceMode.capabilities.showsChatProjects)
        }
        .mokunAlert(.verbatim(deleteTitle), action: .agentDelete, isPresented: Binding(
            get: { viewModel.deleteCandidate != nil },
            set: { if !$0 { viewModel.deleteCandidate = nil } }
        ), presenting: viewModel.deleteCandidate) { agent in
            Button("Delete", role: .destructive) { viewModel.performDelete(agent) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Its file is removed. Runs it already made stay as chats.")
        }
        .mokunAlert("Discard unsaved changes?", action: .agentEditsDiscard, isPresented: Binding(
            get: { viewModel.pendingIntent != nil },
            set: { if !$0 { viewModel.dismissPendingIntent() } }
        ), presenting: viewModel.pendingIntent) { _ in
            Button("Discard anyway", role: .destructive) { viewModel.confirmPendingIntent() }
            Button("Keep editing", role: .cancel) {}
        } message: { _ in
            Text("The automation you are editing has changes that are not saved. Opening another one closes it.")
        }
    }

    private func refreshHomes() {
        let onScreen = chatProjects.activeProject.flatMap { $0.isSharedChatSpace ? nil : $0.id }
        viewModel.homes = AgentHomeCatalog(records: chatProjects.chatTabProjects, onScreenProjectId: onScreen)
    }

    private func configure() {
        refreshHomes()
        appState.navigationGuard.register(
            owner: viewModel,
            hasUnsavedWork: { [weak viewModel] in viewModel?.editor?.hasUnsavedChanges == true },
            discard: { [weak viewModel] in viewModel?.closeEditor() }
        )
        viewModel.follow(scope: runtimeScope, triggersEditable: appState.surfaceMode.capabilities.showsChatProjects)
        viewModel.onOpenSession = { id in
            SessionListViewModel.focusSession(id: id, apiService: apiService, appState: appState)
        }
        viewModel.onNotice = { text, isError in appState.showToast(text, isError: isError) }
        viewModel.chatRuntime = { [weak background] in background?.agentActions() }
        loginItem?.refresh()
        viewModel.applyStatus(apiService.currentState?.agentsStatus)
        viewModel.load()
        viewModel.loadInbox()
        viewModel.loadTemplates()
        consume(appState.agentsIntent)
    }

    private func consume(_ intent: AgentsPageIntent?) {
        guard let intent else { return }
        appState.agentsIntent = nil
        viewModel.apply(intent: intent)
    }

    private var catalogGroups: [ProviderModelGroup] {
        (apiService.cachedSettings?.catalogGroups(
            catalog: apiService.cachedProviderCatalog,
            hiding: apiService.chromeState?.unavailableModels ?? []
        )) ?? []
    }

    private func deleteAction(for editor: AgentEditorModel) -> (() -> Void)? {
        guard editor.draft.savedName != nil,
              let agent = viewModel.agents.first(where: { $0.name == editor.draft.savedName && !$0.readOnly })
        else { return nil }
        return { viewModel.confirmDelete(agent) }
    }

    // MARK: Overview

    private var overview: some View {
        ChatDestinationScaffold(
            title: String(localized: "Automations"),
            subtitle: appState.surfaceMode.capabilities.showsChatProjects
                ? String(localized: "An automation is started by you, a schedule or a folder. Every run is its own chat.")
                : String(localized: "An automation is started by you or with @ in a chat. Every run is its own chat.")
        ) {
            HStack(spacing: 8) {
                Button { viewModel.setAllPaused(!viewModel.allPaused) } label: {
                    Label(
                        viewModel.allPaused ? String(localized: "Resume all automations") : String(localized: "Pause all automations"),
                        systemImage: viewModel.allPaused ? "play.circle" : "pause.circle"
                    )
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                Button { viewModel.beginNew() } label: {
                    Label("New automation", systemImage: "plus")
                }
                .buttonStyle(MokunPrimaryButtonStyle())
            }
        } content: {
            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                if viewModel.allPaused { AgentsPausedNotice { viewModel.setAllPaused(false) } }
                if let loginItem, !loginItem.isOn, viewModel.hasTriggersNeedingMokun { AgentsNeedMokunNotice(loginItem: loginItem) }
                if let note = background?.workspaceNote { AgentWorkspaceNote(text: note) }
                describeOrConfirm
                if !viewModel.waiting.isEmpty { waitingSection }
                if showsResults { AgentResultsSection(viewModel: viewModel) }
                agentsSection
                AgentTemplatesSection(viewModel: viewModel)
            }
        }
    }

    @ViewBuilder
    private var describeOrConfirm: some View {
        if case .confirm(let confirm) = viewModel.draftPhase {
            AgentDraftConfirmCard(
                confirm: confirm,
                onEdit: { viewModel.editDraft() },
                onCreate: { viewModel.createDraft() },
                onCreateAndSimulate: { viewModel.createDraft(simulate: true) },
                onCancel: { viewModel.cancelDraft() }
            )
        } else {
            AgentsDescribeCard(viewModel: viewModel)
        }
    }

    /// Results appear once there is an agent or a run to show.
    private var showsResults: Bool {
        !viewModel.agents.isEmpty || !viewModel.inbox.isEmpty
    }

    private var waitingSection: some View {
        settingsSection(String(localized: "Waiting for you · \(viewModel.waiting.count)")) {
            ForEach(viewModel.waiting) { item in
                AgentWaitingRow(
                    item: item,
                    isBusy: viewModel.answering.contains(item.sessionId),
                    canAlwaysAllow: viewModel.canAlwaysAllow(item),
                    onOpen: {
                        SessionListViewModel.focusSession(id: item.sessionId, apiService: apiService, appState: appState)
                    },
                    onAnswer: { viewModel.answer(item, $0) }
                )
            }
        }
    }

    /// The list is the page's one card; the page title above it already names it.
    private var listTitle: String { String(localized: "Your automations") }

    @ViewBuilder
    private var agentsSection: some View {
        if let error = viewModel.loadError, viewModel.agents.isEmpty {
            MokunEmptyState(
                title: "Couldn't load automations",
                message: .verbatim(error),
                systemImage: "exclamationmark.triangle",
                scale: .panel
            ) {
                Button("Retry") { viewModel.load() }
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
        } else if viewModel.agents.isEmpty {
            if viewModel.isLoading {
                MokunListSkeleton(rows: 3, rowHeight: MokunControlSize.primaryButton)
            } else {
                MokunEmptyState(
                    title: "No automations yet",
                    message: "Describe a job above, or start from a template.",
                    systemImage: "bolt",
                    scale: .panel
                )
            }
        } else {
            settingsSection(listTitle, accessory: {
                if !viewModel.homeFilterOptions.isEmpty { AgentHomeFilterMenu(viewModel: viewModel) }
            }) {
                ForEach(viewModel.shownAgents) { agent in
                    AgentListRow(
                        agent: agent,
                        homeProject: viewModel.triggersEditable ? viewModel.homeTag(of: agent) : nil,
                        globalPaused: viewModel.allPaused,
                        pending: viewModel.pendingLines(for: agent),
                        didNotRun: viewModel.didNotRunLine(for: agent),
                        onEdit: { viewModel.edit(agent) },
                        onCheck: { viewModel.edit(agent, checking: true) },
                        onRunNow: { viewModel.runNow(agent) },
                        onSetPaused: { viewModel.setPaused(agent, $0) },
                        onDelete: { viewModel.confirmDelete(agent) }
                    )
                }
            }
            .environment(\.settingsPaneTitle, listTitle)
        }
    }
}

/// More code workspaces have schedules than the runtime pool keeps up: the rest run only while open.
struct AgentWorkspaceNote: View {
    let text: String

    var body: some View {
        Label {
            Text(text)
                .font(MokunType.chrome(MokunType.bodySmall))
                .fixedSize(horizontal: false, vertical: true)
        } icon: {
            MokunSymbolImage(name: "info.circle", pointSize: MokunIconSize.inline, weight: .semibold)
                .accessibilityHidden(true)
        }
        .foregroundStyle(MokunTheme.inkSecondary)
    }
}

/// Schedules and folders fire only while Mokun runs; the switch is the same login item as in Settings.
struct AgentsNeedMokunNotice: View {
    let loginItem: LoginItemModel

    var body: some View {
        MokunNoticeCard(
            tone: .info,
            title: String(localized: "Schedules need Mokun running"),
            systemImage: "power",
            content: {
                MokunNoticeText(String(localized: "Automations with a schedule or a folder only start while Mokun is open. Open Mokun at login keeps them going."))
            },
            trailing: {
                Toggle(
                    String(localized: "Open Mokun at login"),
                    isOn: Binding(get: { loginItem.isOn }, set: { loginItem.setEnabled($0) })
                )
                .toggleStyle(.mokunSwitch)
                .controlSize(.small)
                .tint(MokunTheme.accent)
                .fixedSize()
            }
        )
    }
}
