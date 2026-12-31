// Chat/BottomTerminalPanel.swift
// Sliding terminal drawer at the bottom of ChatView — tabbed, themed, resizable.
// Each tab is a real terminal (SwiftTerm) on the user's login shell in one
// project; the tab store lives in MokunAppState, so closing the drawer or
// switching project or mode leaves the shells running until a tab is closed.
// ChatView sets it as an inset shell card (`.shellFloatingCard(.inset)`), like
// the editor card; the header uses the shared toolbar chrome.

import SwiftUI

// MARK: - Tab model

@MainActor
struct TerminalTab: Identifiable {
    let id: UUID
    let index: Int
    let session: TerminalSession
    let screen: SwiftTermScreen

    init(index: Int, workspaceRoot: String, session: TerminalSession) {
        id = UUID()
        self.index = index
        self.session = session
        screen = SwiftTermScreen()
        session.attach(screen: screen)
        session.configure(workspaceRoot: workspaceRoot)
    }

    /// The project folder's name and the tab's number, which tells two tabs of one folder apart.
    var label: String {
        let folder = URL(fileURLWithPath: session.workspaceRoot ?? "").lastPathComponent
        return "\(folder) \(index)"
    }
}

// MARK: - Tab store

@MainActor
@Observable
final class TerminalTabStore {
    var tabs: [TerminalTab] = []
    var activeTabId: UUID? = nil
    private var nextIndex = 1
    /// The panel is on screen, so the active tab is what the user is looking at.
    @ObservationIgnored var isDrawerShown = false
    @ObservationIgnored private let makeSession: @MainActor () -> TerminalSession

    init(makeSession: (@MainActor () -> TerminalSession)? = nil) {
        self.makeSession = makeSession ?? { TerminalSession() }
    }

    var activeTab: TerminalTab? { tabs.first { $0.id == activeTabId } }

    /// Folders with a tab that holds its runtime: a running shell the user has typed into.
    var heldRoots: Set<String> {
        Set(tabs.filter { $0.session.holdsRuntime }.compactMap { $0.session.workspaceRoot })
    }

    /// The folder a shell opened now would start in: nil while the runtime, the client's
    /// connection and the surface do not agree on one code project.
    static func servedProject(
        state: RuntimeManager.RuntimeState, mode: MokunSurfaceMode, folder: URL?, runtimePort: Int?, clientURL: String
    ) -> String? {
        guard state == .running, mode == .code, let folder, let runtimePort,
              URL(string: clientURL)?.port == runtimePort
        else { return nil }
        return folder.standardizedFileURL.path
    }

    /// Brings a tab of `project` to the front, opening one when there is none; other projects' tabs stay.
    func show(project: String?) {
        guard let project, activeTab?.session.workspaceRoot != project else { return }
        if let tab = tabs.last(where: { $0.session.workspaceRoot == project }) {
            activeTabId = tab.id
        } else {
            addTab(workspaceRoot: project)
        }
    }

    func addTab(workspaceRoot: String) {
        let tab = TerminalTab(index: nextIndex, workspaceRoot: workspaceRoot, session: makeSession())
        nextIndex += 1
        tab.session.onAbandoned = { [weak self, id = tab.id] in
            // The tab on screen stays, ended: a drawer must not empty itself under the user's eyes.
            guard let self, !(self.isDrawerShown && self.activeTabId == id) else { return }
            self.closeTab(id)
        }
        tabs.append(tab)
        activeTabId = tab.id
    }

    func closeTab(_ id: UUID) {
        tabs.first { $0.id == id }?.session.stop()
        tabs.removeAll { $0.id == id }
        if activeTabId == id { activeTabId = tabs.last?.id }
    }
}

// MARK: - Bottom Terminal Panel

struct BottomTerminalPanel: View {
    @Bindable var store: TerminalTabStore
    @Binding var isVisible: Bool
    /// `TerminalTabStore.servedProject` now.
    var project: String?
    var maximumHeight: CGFloat = 600

    @AppStorage(MokunDefaultsKey.terminalPanelHeight) private var storedHeight: Double = MokunDefaultsKey.Default.terminalPanelHeight
    @State private var dragHeight: CGFloat? = nil

    private var panelHeight: CGFloat {
        min(maximumHeight, max(120, dragHeight ?? CGFloat(storedHeight)))
    }

    var body: some View {
        VStack(spacing: 0) {
            resizeHandle
            header
            divider

            if let tab = store.activeTab {
                TerminalBodyView(session: tab.session, screen: tab.screen, project: project)
                    .id(tab.id)
            } else {
                Spacer()
            }
        }
        .frame(height: panelHeight)
        .onAppear {
            store.isDrawerShown = true
            store.show(project: project)
            store.activeTab?.session.focus()
        }
        .onDisappear { store.isDrawerShown = false }
        .onChange(of: project) { _, next in store.show(project: next) }
        .onChange(of: store.activeTabId) { _, _ in store.activeTab?.session.focus() }
    }

    // MARK: Resize handle

    private var resizeHandle: some View {
        ZStack {
            Color.clear.frame(maxWidth: .infinity).frame(height: 10)

            Capsule(style: .continuous)
                .fill(MokunTheme.borderSoft.opacity(MokunOpacity.strong))
                .frame(width: 32, height: 3)
        }
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 1, coordinateSpace: .global)
                .onChanged { value in
                    let proposed = min(maximumHeight, CGFloat(storedHeight)) - value.translation.height
                    dragHeight = min(maximumHeight, max(120, proposed))
                }
                .onEnded { _ in
                    if let h = dragHeight { storedHeight = Double(h) }
                    dragHeight = nil
                }
        )
        .onHover { inside in
            MokunSplitCursor.setHovering(inside, cursor: .resizeUpDown)
        }
        .accessibilityLabel("Resize terminal")
        .accessibilityValue("\(Int(min(maximumHeight, CGFloat(storedHeight)))) points")
        .accessibilityAdjustableAction { direction in
            let step = 40.0
            let current = min(maximumHeight, CGFloat(storedHeight))
            let proposed = direction == .increment ? current + step : current - step
            storedHeight = Double(min(maximumHeight, max(120, proposed)))
        }
    }

    // MARK: Header / tab strip

    private var header: some View {
        HStack(spacing: 2) {
            MokunHorizontalStrip {
                HStack(spacing: 4) {
                    ForEach(store.tabs) { tab in
                        TabPill(
                            tab: tab,
                            isActive: tab.id == store.activeTabId,
                            onSelect: { store.activeTabId = tab.id },
                            onClose: {
                                store.closeTab(tab.id)
                                if store.tabs.isEmpty { isVisible = false }
                            }
                        )
                    }
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            MokunToolbarButton(systemImage: "plus", help: "New terminal tab") {
                if let project { store.addTab(workspaceRoot: project) }
            }
            .disabled(project == nil)

            MokunToolbarSeparator()

            MokunToolbarButton(systemImage: "xmark", help: "Close terminal") {
                isVisible = false
            }
        }
        .padding(.trailing, 8)
        .frame(height: 36)
    }

    private var divider: some View {
        MokunDivider(strength: .section)
    }
}

// MARK: - Tab Pill

/// Terminal tab: `MokunTabPill` with a spinner while its shell starts.
private struct TabPill: View {
    let tab: TerminalTab
    let isActive: Bool
    let onSelect: () -> Void
    let onClose: () -> Void

    @Bindable var session: TerminalSession

    init(tab: TerminalTab, isActive: Bool, onSelect: @escaping () -> Void, onClose: @escaping () -> Void) {
        self.tab = tab
        self.isActive = isActive
        self.onSelect = onSelect
        self.onClose = onClose
        self.session = tab.session
    }

    var body: some View {
        MokunTabPill(
            title: tab.label, isActive: isActive, monospaced: true, help: session.workspaceRoot,
            onSelect: onSelect, onClose: onClose
        ) {
            if session.isStarting {
                MokunSpinner(size: .mini, tint: MokunTheme.accent)
            } else {
                Image(systemName: "terminal")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                    .foregroundStyle(isActive ? MokunTheme.accent : MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            }
        }
    }
}

// MARK: - Terminal Body

/// The tab's terminal; when its shell has ended, the exit stays on screen and
/// a button opens a new one in the same terminal.
private struct TerminalBodyView: View {
    @Bindable var session: TerminalSession
    let screen: SwiftTermScreen
    let project: String?

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            TerminalScreenView(screen: screen)
                .overlay(alignment: .topLeading) { TerminalSelectionButton(selection: screen.selection) }
                .padding(.leading, 10)
                .padding(.top, 6)
                .background(MokunTheme.panelBackground)
                .accessibilityLabel("Terminal")

            if session.hasExited {
                Button { session.restart(in: project) } label: {
                    Text("New shell")
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .padding(12)
                .transition(.opacity)
            }
        }
        .animation(MokunMotion.quick, value: session.hasExited)
    }
}
