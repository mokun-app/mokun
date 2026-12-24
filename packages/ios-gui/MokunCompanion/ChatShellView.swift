import SwiftUI
import UIKit

/// Reads the list again when the app returns or another chat opens while a chat is marked unavailable.
private struct UnavailableChatRecheck: ViewModifier {
    let target: ChatTarget
    @EnvironmentObject private var api: CompanionAPI
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        content
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { api.recheckUnavailableChats() }
            }
            .onChange(of: target.viewId) { _, _ in api.recheckUnavailableChats() }
    }
}

/// The connected app: one chat on screen and the drawer beside it, like the ChatGPT and Claude apps.
/// Chats, projects, search, Automations, Archive and Settings all live in the drawer.
struct ChatShellView: View {
    let host: CompanionHost
    @EnvironmentObject private var api: CompanionAPI
    @StateObject private var shell = ChatShellModel()
    @StateObject private var codeCatalog = CodeCatalog()
    @StateObject private var codeStore = CodeSurfaceStore()
    @State private var dragX: CGFloat = 0
    @State private var dragging = false
    /// Where a drag began that the content owns; the drawer ignores the rest of it.
    @State private var heldStart: CGPoint?
    /// True while a finger is down on the shell; it falls back by itself when the system cancels the touch,
    /// which `onEnded` never reports.
    @GestureState private var fingerDown = false

    private static let settle = Animation.spring(duration: 0.34, bounce: 0)

    var body: some View {
        // The outer reader is the safe area, the inner one the whole screen: the card's corners reach the
        // screen's edges while the drawer keeps clear of the status bar and home indicator.
        GeometryReader { safe in
        GeometryReader { geo in
            let top = safe.frame(in: .global).minY
            let bottom = max(0, geo.size.height - safe.size.height - top)
            let width = DrawerGesture.width(container: geo.size.width)
            let progress = DrawerGesture.progress(open: shell.drawerOpen, drag: dragX, width: width)
            ZStack(alignment: .leading) {
                CompanionTheme.sidebarBackground
                ChatDrawerView(host: host)
                    .padding(.top, top)
                    .padding(.bottom, bottom)
                    .frame(width: width)
                    .scrollDisabled(dragging)
                    .offset(x: DrawerGesture.drawerOffset(progress: progress, width: width))
                    .allowsHitTesting(shell.drawerOpen)
                    .accessibilityHidden(!shell.drawerOpen)
                chatCard(progress: progress)
                    .offset(x: width * progress)
            }
            .simultaneousGesture(drawerDrag(container: geo.size.width, width: width))
            .onChange(of: fingerDown) { _, down in
                // After `onEnded` has settled the drag; only a cancelled one is still dragging here.
                if !down { Task { @MainActor in abandonDrag() } }
            }
        }
        .ignoresSafeArea(.container)
        }
        .environment(\.chatShell, actions)
        .environmentObject(codeCatalog)
        .environmentObject(codeStore)
        .task { await codeCatalog.refresh(using: api) }
        .onChange(of: shell.drawerOpen) { _, open in
            guard open else { return }
            api.recheckUnavailableChats()
            Task { await codeCatalog.refresh(using: api) }
        }
        .modifier(UnavailableChatRecheck(target: shell.target))
        .onDisappear { codeStore.closeAll() }
        .sheet(item: $shell.sheet) { sheetContent($0) }
        .confirmationDialog("Leave incognito?", isPresented: leaving, titleVisibility: .visible) {
            Button("Leave and delete", role: .destructive) { leaveIncognito() }
            Button("Cancel", role: .cancel) { shell.pendingLeave = nil }
        } message: {
            Text("This chat and its files are deleted.")
        }
        .onAppear { openPendingSession() }
        .onChange(of: api.pendingOpenSessionId) { _, _ in openPendingSession() }
        .onChange(of: shell.target) { _, target in api.shownCodeSessionId = ChatShellPolicy.shownCodeSessionId(target) }
        // The pairing sheet belongs to the app root; a page of the shell open over it would hold it back.
        .onChange(of: api.pendingPairing?.id) { _, id in
            if id != nil { shell.sheet = nil }
        }
        .onChange(of: api.pendingShare) { _, share in
            // Shared content arrives in a fresh draft; an incognito chat still asks before it is left.
            guard share != nil else { return }
            shell.sheet = nil
            go(.draft(DraftChat()))
        }
        // Staying in the incognito chat, by Cancel or by dismissing the question, refuses what was shared.
        .onChange(of: shell.pendingLeave) { old, new in
            guard ChatShellPolicy.declinedLeaving(pending: old, new: new, current: shell.target) else { return }
            api.pendingShare?.discard()
            api.pendingShare = nil
        }
        .onChange(of: api.sessions) { old, new in
            if case .chat(let open) = shell.target, ChatShellPolicy.chatLeftList(id: open.id, old: old, new: new) {
                shell.show(.draft(DraftChat()))
            }
        }
    }

    // MARK: - Main screen

    /// The chat as a card over the drawer: rounded, shadowed and washed toward the sidebar's tone in step
    /// with the drawer, so the open drawer reads as the brighter, active layer.
    /// Tapping its visible edge closes the drawer. The chat holds still while the drawer moves or is open:
    /// disabling its scroll views also cancels a pan they began before the drawer took the drag.
    private func chatCard(progress: Double) -> some View {
        let shape = RoundedRectangle(cornerRadius: DrawerGesture.cardRadius * progress, style: .continuous)
        return mainScreen
            .scrollDisabled(dragging || shell.drawerOpen)
            .allowsHitTesting(!shell.drawerOpen)
            .accessibilityHidden(shell.drawerOpen)
            .overlay {
                CompanionTheme.sidebarBackground
                    .opacity(CompanionOpacity.dimmed * progress)
                    .allowsHitTesting(shell.drawerOpen)
                    .onTapGesture { setDrawer(false) }
                    .accessibilityHidden(true)
            }
            .clipShape(shape)
            .background { shape.fill(CompanionTheme.windowBackground).companionElevation(.popover).opacity(progress) }
    }

    private var mainScreen: some View {
        NavigationStack {
            switch shell.target {
            case .draft(let draft) where draft.codeProject != nil:
                if let project = draft.codeProject { CodeSurfaceHost(project: project, target: shell.target, host: host) }
            case .chat(let session) where session.codeProject != nil:
                if let project = session.codeProject { CodeSurfaceHost(project: project, target: shell.target, host: host) }
            case .draft(let draft):
                ChatView(
                    session: ChatDraftPolicy.placeholder(
                        for: draft, genericRoot: api.sharedChatSpaceRoot),
                    draft: draft)
                    .id(shell.target.viewId)
            case .chat(let session):
                ChatView(session: session).id(shell.target.viewId)
            }
        }
    }

    @ViewBuilder
    private func sheetContent(_ sheet: ShellSheet) -> some View {
        switch sheet {
        case .settings:
            SettingsView()
        case .archive:
            NavigationStack { ArchivePageView().toolbar { doneButton } }
        case .automations:
            NavigationStack { AutomationsView().toolbar { doneButton } }
        case .designs:
            NavigationStack { DesignsPage().toolbar { doneButton } }
        case .library:
            NavigationStack { LibraryPage().toolbar { doneButton } }
        }
    }

    private var doneButton: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) { Button("Done") { shell.sheet = nil } }
    }

    // MARK: - Moves

    private var currentChatId: String? {
        if case .chat(let session) = shell.target { return session.id }
        return nil
    }

    private var actions: ChatShellActions {
        ChatShellActions(
            currentSessionId: currentChatId,
            openChat: { go(.chat($0)) },
            newChat: { newChat(in: $0) },
            newCodeChat: { go(.draft(DraftChat(codeProject: $0))) },
            openDrawer: { setDrawer(true) },
            present: { shell.sheet = $0 },
            adopt: { shell.show(.chat($0)) },
            adoptToTalk: { shell.showToTalk($0) },
            takeTalk: { shell.takeTalk(in: $0) },
            retargetDraft: { retarget($0, carry: $1) },
            takeCarry: { shell.takeCarry(for: $0) },
            picker: DraftPickerLayout.make(projects: api.projects, code: codeCatalog.reply),
            setDraftIncognito: { on in shell.editDraft { $0.incognito = on } },
            leaveChat: { go(.draft(DraftChat())) }
        )
    }

    /// Every move away from the open chat goes through here, so an incognito chat is never dropped unasked.
    private func go(_ next: ChatTarget) {
        let incognito = currentChatId.map { IncognitoChatPolicy.isIncognito(api.state, sessionId: $0) } ?? false
        if ChatShellPolicy.asksBeforeLeaving(current: shell.target, next: next, currentIsIncognito: incognito) {
            shell.pendingLeave = next
        } else {
            shell.show(next)
        }
    }

    /// The picker moved the draft. A move to another runtime's view hands the composer over.
    private func retarget(_ destination: DraftDestination, carry: DraftCarry) {
        guard case .draft(let old) = shell.target else { return }
        let next = ChatDraftPolicy.retarget(old, to: destination)
        let before = shell.target.viewId
        shell.editDraft { $0 = next }
        if shell.target.viewId != before { shell.stash(carry.forNewSurface, for: next.id) }
    }

    /// On a draft, "New chat" keeps what was typed and only moves its project.
    private func newChat(in project: DraftProject?) {
        if case .draft = shell.target {
            retarget(.chat(project), carry: DraftCarry())
            shell.editDraft { $0.incognito = false }
            setDrawer(false)
        } else {
            go(.draft(DraftChat(project: project)))
        }
    }

    private var leaving: Binding<Bool> {
        Binding(get: { shell.pendingLeave != nil }, set: { if !$0 { shell.pendingLeave = nil } })
    }

    private func leaveIncognito() {
        guard let next = shell.pendingLeave, let id = currentChatId else { return }
        Haptics.warning()
        shell.pendingLeave = nil
        shell.show(next)
        Task { await api.deleteSession(id: id) }
    }

    private func openPendingSession() {
        guard let id = api.pendingOpenSessionId else { return }
        api.pendingOpenSessionId = nil
        if let target = ChatShellPolicy.notificationTarget(sessionId: id, sessions: api.sessions) {
            go(target)
            return
        }
        // A cold launch taps before the list is loaded; a code chat must reach its repo's surface, not a chat view.
        Task {
            await api.refreshSessions()
            go(ChatShellPolicy.notificationTarget(sessionId: id, sessions: api.sessions)
                ?? .chat(.agentRun(id: id, title: nil)))
        }
    }

    // MARK: - Drawer

    private func setDrawer(_ open: Bool) {
        if open && !shell.drawerOpen { Haptics.tap() }
        // Either way the keyboard goes: the drawer's search field keeps focus through a close otherwise.
        KeyboardDismiss.now()
        withAnimation(Self.settle) {
            dragX = 0
            shell.drawerOpen = open
        }
    }

    /// Global coordinates, so the start point hit-tests in the window; the shell spans it from x = 0.
    private func drawerDrag(container: CGFloat, width: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: DrawerGesture.minimumTravel, coordinateSpace: .global)
            .updating($fingerDown) { _, state, _ in state = true }
            .onChanged { value in
                if !dragging {
                    guard value.startLocation != heldStart else { return }
                    let owner = DrawerGesture.owner(
                        open: shell.drawerOpen, startX: value.startLocation.x, translation: value.translation,
                        container: container)
                    if owner == .undecided { return }
                    // A table dragged back to its start keeps the rest of that drag too.
                    if owner == .content
                        || (!shell.drawerOpen && DrawerScrollProbe.contentKeepsRightwardDrag(at: value.startLocation))
                    {
                        heldStart = value.startLocation
                        return
                    }
                    dragging = true
                }
                dragX = shell.drawerOpen
                    ? min(0, max(-width, value.translation.width))
                    : min(width, max(0, value.translation.width))
            }
            .onEnded { value in
                heldStart = nil
                guard dragging else { return }
                dragging = false
                let open = DrawerGesture.settlesOpen(
                    open: shell.drawerOpen, predictedTravel: value.predictedEndTranslation.width, width: width)
                setDrawer(open)
            }
    }

    /// A drag the system cancelled: the drawer goes back to the side it was on and the chat scrolls again.
    private func abandonDrag() {
        heldStart = nil
        guard dragging else { return }
        dragging = false
        setDrawer(shell.drawerOpen)
    }
}
