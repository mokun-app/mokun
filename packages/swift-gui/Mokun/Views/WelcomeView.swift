// Views/WelcomeView.swift
// Shown on cold launch when no runtime is connected: the greeting, the three
// spaces — Code, Chat, Design, equal in weight, the one used last marked —
// and one recent list across them. Mirrors Tauri `features/welcome/WelcomeView.tsx`.

import SwiftUI

struct WelcomeView: View {
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recentProjects
    @Environment(ChatProjectStore.self) private var chatProjects

    @State private var launching: ClientSurface?
    @State private var greeting = WelcomeGreetings.pick()

    private var lastUsed: ClientSurface {
        DesignTabStore.rememberedSurface(mode: appState.surfaceMode)
    }

    private var recents: [WelcomeRecentEntry] {
        WelcomeRecentEntry.merged(folders: recentProjects.projects, projects: chatProjects.projects.filter { !$0.isArchived })
    }

    var body: some View {
        GeometryReader { geometry in
            ScrollView(.vertical, showsIndicators: false) {
                VStack(spacing: 40) {
                    header
                    VStack(spacing: 16) {
                        if let error = runtimeManager.errorMessage {
                            errorBanner(error)
                        }
                        spaces
                    }
                    recentSection
                }
                .frame(maxWidth: MokunTheme.composerMaxWidth)
                .padding(.horizontal, 32)
                .padding(.vertical, 48)
                .frame(maxWidth: .infinity)
                .frame(minHeight: geometry.size.height)
            }
        }
        .frame(minWidth: 520, minHeight: 460)
        .disabled(launching != nil)
        .onAppear {
            greeting = WelcomeGreetings.pick()
            // A dialog left from a runtime that ended has no shell here to show it.
            appState.dismissModal()
        }
        .onChange(of: appState.presentedModal) { _, modal in
            // A warm runtime is up before this page has left the window; from then on the dialog is the shell's.
            if modal == .settings, runtimeManager.state != .running { openSettings() }
        }
    }

    // MARK: - Sections

    private var header: some View {
        VStack(spacing: 20) {
            Image("mokun-logo")
                .resizable()
                .interpolation(.high)
                .scaledToFit()
                .frame(width: 56, height: 56)
                .accessibilityLabel("Mokun")
            Text(greeting)
                .mokunText(.pageTitle)
                .foregroundStyle(MokunTheme.ink)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    private var spaces: some View {
        let cards = Group {
            card(.code, subtitle: String(localized: "Open a project and build it together."), action: { openCode() })
            card(.chat, subtitle: String(localized: "Ask anything, no project needed."), action: { launchChatRuntime(.chat) })
            card(.design, subtitle: String(localized: "Sites, decks and prototypes with a live preview."), action: { launchChatRuntime(.design) })
        }
        // Side by side while each card gets ~200 pt; the ideal width keeps
        // ViewThatFits from measuring the unwrapped subtitles.
        return ViewThatFits(in: .horizontal) {
            HStack(alignment: .top, spacing: 12) { cards.frame(minWidth: 200, idealWidth: 220, maxWidth: .infinity) }
                .fixedSize(horizontal: false, vertical: true)
            VStack(spacing: 12) { cards }
        }
    }

    private func card(_ surface: ClientSurface, subtitle: String, action: @escaping () -> Void) -> some View {
        WelcomeSpaceCard(
            surface: surface,
            subtitle: subtitle,
            isLastUsed: surface == lastUsed,
            isLaunching: launching == surface,
            action: action
        )
    }

    private var recentSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text("Recent")
                    .mokunText(.panelTitle)
                    .foregroundStyle(MokunTheme.ink)
                Text("Your last spaces, without the archaeology.")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            if recents.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Nothing here yet.")
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    Text("Open one good project and this area will become your cozy little launch shelf.")
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .strokeBorder(MokunTheme.borderSoft, style: StrokeStyle(lineWidth: 1, dash: [3, 4]))
                )
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 320), spacing: 8)], spacing: 4) {
                    ForEach(recents) { entry in
                        WelcomeRecentRow(entry: entry, onOpen: { open(entry) }, onRemove: removeAction(for: entry))
                    }
                }
            }
        }
    }

    private func errorBanner(_ error: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(MokunTheme.warning)
                .accessibilityHidden(true)
            Text(error)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelMuted)
        )
    }

    // MARK: - Actions

    /// Settings live in the runtime, so the space used last opens underneath them. Opening a space closes
    /// every dialog: the page asked for is kept and shown once the space is up.
    private func openSettings() {
        let landing = appState.settingsLanding
        appState.dismissModal()
        guard launching == nil else { return }
        let showSettings = {
            if runtimeManager.state == .running { appState.presentSettings(landing: landing) }
        }
        switch lastUsed {
        case .code: openCode(then: showSettings)
        case .chat, .design: launchChatRuntime(lastUsed, then: showSettings)
        }
    }

    /// The last folder when there is one, else the Code tab's start page; no dialog opens from here.
    private func openCode(then: @escaping () -> Void = {}) {
        if let url = ModeSwitchCoordinator.rememberedCodeWorkspace(appState: appState, recentProjects: recentProjects) {
            return launchCode(url, then: then)
        }
        launching = .code
        do {
            try ModeSwitchCoordinator.openCodeStart(
                appState: appState,
                runtimeManager: runtimeManager,
                chatProjects: chatProjects,
                stopCurrentRuntime: false
            ) {
                launching = nil
                then()
            }
        } catch {
            runtimeManager.errorMessage = String(localized: "Could not prepare chat storage: \(error.localizedDescription)")
            launching = nil
        }
    }

    private func launchCode(_ url: URL, then: @escaping () -> Void = {}) {
        launching = .code
        ModeSwitchCoordinator.launchCodeWorkspace(
            url,
            appState: appState,
            runtimeManager: runtimeManager,
            recentProjects: recentProjects,
            stopCurrentRuntime: false
        ) {
            launching = nil
            then()
        }
    }

    /// Chat and Design both run on the chat runtime in the Chat tab's project;
    /// Design lands on its start page (projects are in the recent list).
    private func launchChatRuntime(_ surface: ClientSurface, then: @escaping () -> Void = {}) {
        launching = surface
        DesignTabStore.prepareLaunch(surface)
        do {
            try ModeSwitchCoordinator.launchActiveChatProject(
                appState: appState,
                runtimeManager: runtimeManager,
                chatProjects: chatProjects,
                stopCurrentRuntime: false
            ) {
                launching = nil
                then()
            }
        } catch {
            runtimeManager.errorMessage = String(localized: "Could not prepare chat storage: \(error.localizedDescription)")
            launching = nil
        }
    }

    private func launchProject(_ project: ChatProject, surface: ClientSurface) {
        launching = surface
        DesignTabStore.prepareLaunch(surface, designProjectId: surface == .design ? project.id : nil)
        do {
            try ModeSwitchCoordinator.launchChatProject(
                project,
                appState: appState,
                runtimeManager: runtimeManager,
                chatProjects: chatProjects,
                stopCurrentRuntime: false
            ) {
                launching = nil
            }
        } catch {
            runtimeManager.errorMessage = String(localized: "Could not open the project: \(error.localizedDescription)")
            launching = nil
        }
    }

    private func open(_ entry: WelcomeRecentEntry) {
        switch entry.target {
        case .folder(_, let path):
            launchCode(URL(fileURLWithPath: path))
        case .chatProject(let id):
            guard let project = chatProjects.project(with: id) else { return }
            launchProject(project, surface: entry.surface)
        }
    }

    private func removeAction(for entry: WelcomeRecentEntry) -> (() -> Void)? {
        guard case .folder(let id, _) = entry.target else { return nil }
        return { recentProjects.remove(id: id) }
    }
}
