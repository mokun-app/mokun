import MokunGUIKit
import SwiftUI

/// Full-screen sheet with the live page of this chat's browser pane. Polling
/// runs only while the sheet is on screen and the app is active.
struct BrowserPaneView: View {
    let sessionId: String
    var request: BrowserPaneRequest? = nil
    @EnvironmentObject private var api: CompanionAPI
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var store = BrowserPaneStore(transport: nil)
    @State private var address = ""
    @State private var launchpad: BrowserPaneLaunchpad?
    @State private var typing = false
    @State private var typed = ""
    @State private var typedBefore = ""
    @FocusState private var addressFocused: Bool
    @FocusState private var typingFocused: Bool

    var body: some View {
        NavigationStack {
            VStack(spacing: CompanionSpace.s0) {
                addressBar
                statusBars
                ZStack {
                    BrowserPaneSurface(store: store)
                    if let certificate = store.state?.certificate {
                        BrowserPaneCertificateWarning(
                            certificate: certificate,
                            onBack: { store.navigate(action: "dismissWarning") },
                            onProceed: { store.navigate(action: "proceedUnsafe") })
                    } else if store.hasAnswer, store.state?.isBlankPage ?? true {
                        startPage
                    }
                }
                if typing { typingBar }
                controls
            }
            .companionBackground()
            .navigationTitle(store.state.map { $0.title.isEmpty ? $0.url : $0.title } ?? String(localized: "Browser"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Done") { dismiss() }.tint(CompanionTheme.ink)
                }
            }
        }
        .browserPanePrompts(store: store)
        .onAppear {
            store.attach(api)
            if scenePhase == .active {
                store.start(sessionId: sessionId)
                if let request { store.open(request) }
            }
        }
        .task { launchpad = await api.browserPaneLaunchpad(sessionId: sessionId) }
        .onDisappear { store.stop() }
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .active: store.start(sessionId: sessionId)
            case .background: store.stop()
            default: break
            }
        }
        .onChange(of: store.state?.url) { _, url in
            if !addressFocused { address = url ?? "" }
        }
        // A tap into a page field raises the keyboard, a tap elsewhere drops it; either way the typing
        // field starts empty, so a Backspace never reaches back into the field before.
        .onChange(of: store.pageFocus) { _, focus in
            guard let focus else { return }
            typed = ""
            typedBefore = ""
            typing = focus.takesText
            typingFocused = focus.takesText
        }
    }

    // MARK: Chrome

    private var addressBar: some View {
        HStack(spacing: CompanionSpace.s8) {
            TextField("Address", text: $address)
                .textFieldStyle(.roundedBorder)
                .keyboardType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.go)
                .focused($addressFocused)
                .onSubmit {
                    store.navigate(to: address)
                    addressFocused = false
                }
            if store.state?.loading == true { ProgressView().controlSize(.small) }
        }
        .padding(.horizontal, CompanionSpace.s12)
        .padding(.vertical, CompanionSpace.s8)
    }

    @ViewBuilder
    private var statusBars: some View {
        if let state = store.state {
            if state.agentActing || state.userDriving {
                BrowserAgentDock(state: state, stop: { Task { await api.stopGeneration() } }, drive: store.drive)
            } else if let action = state.lastAction {
                Text(action.label)
                    .font(.caption)
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .lineLimit(1)
                    .padding(.horizontal, CompanionSpace.s12)
            }
            if state.tabs.count > 1 {
                Text("\(state.tabs.count) tabs")
                    .font(.caption)
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
            if let diagnostics = store.diagnostics { diagnosticsHint(diagnostics) }
            // The certificate warning covering the page already says why it did not load.
            if let error = state.loadError, state.certificate == nil {
                notice(String(localized: "The page failed to load: \(error.message)"), tint: CompanionTheme.danger)
                if let task = error.task { BrowserPaneLoadTaskView(task: task) }
            }
            if state.activeTabCrashed {
                HStack {
                    Text("This tab crashed.").font(.footnote)
                    Spacer()
                    Button("Reload") { store.navigate(action: "reload") }.buttonStyle(.bordered)
                }
                .padding(.horizontal, CompanionSpace.s12)
                .padding(.vertical, CompanionSpace.s6)
            }
        }
        // A navigation the certificate stopped fails too; the warning over the page is its answer.
        if let message = store.notice, store.state?.certificate == nil {
            Button { store.notice = nil } label: {
                notice(message, tint: CompanionTheme.danger)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint(String(localized: "Dismiss"))
        }
    }

    private func diagnosticsHint(_ diagnostics: BrowserPaneDiagnostics) -> some View {
        var parts: [String] = []
        if diagnostics.errors > 0 { parts.append(String(localized: "\(diagnostics.errors) errors in the console")) }
        if diagnostics.failedRequests > 0 { parts.append(String(localized: "\(diagnostics.failedRequests) requests failed")) }
        return Text(parts.joined(separator: " · "))
            .font(.caption)
            .foregroundStyle(CompanionTheme.inkMuted)
            .lineLimit(2)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, CompanionSpace.s12)
            .padding(.vertical, CompanionSpace.s2)
    }

    private func notice(_ text: String, tint: Color) -> some View {
        Text(text)
            .font(.footnote)
            .foregroundStyle(tint)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, CompanionSpace.s12)
            .padding(.vertical, CompanionSpace.s4)
    }

    private var startPage: some View {
        BrowserPaneLaunchpadView(
            launchpad: launchpad ?? BrowserPaneLaunchpad(),
            open: { store.navigate(to: $0) },
            focusAddress: { addressFocused = true })
    }

    private var controls: some View {
        HStack {
            control("chevron.backward", "Back", enabled: store.state?.canGoBack == true) { store.navigate(action: "back") }
            Spacer()
            control("chevron.forward", "Forward", enabled: store.state?.canGoForward == true) { store.navigate(action: "forward") }
            Spacer()
            control("arrow.clockwise", "Reload", enabled: store.state != nil) { store.navigate(action: "reload") }
            if store.state != nil {
                Spacer()
                control("keyboard", "Keyboard", enabled: true) {
                    typing.toggle()
                    typingFocused = typing
                }
            }
        }
        .padding(.horizontal, CompanionSpace.s24)
        .padding(.vertical, CompanionSpace.s10)
        .background(CompanionTheme.chromeFill)
    }

    private func control(_ symbol: String, _ label: LocalizedStringKey, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            Image(systemName: symbol).companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .medium))
        }
        .tint(CompanionTheme.ink)
        .disabled(!enabled)
        .accessibilityLabel(label)
    }

    // MARK: Typing

    private var typingBar: some View {
        HStack(spacing: CompanionSpace.s8) {
            TextField("Type on the page", text: $typed)
                .textFieldStyle(.roundedBorder)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.return)
                .focused($typingFocused)
                .onChange(of: typed) { _, new in
                    for input in BrowserPageInput.inputs(editing: typedBefore, to: new) { store.send(input) }
                    typedBefore = new
                }
                .onSubmit {
                    typedBefore = ""
                    typed = ""
                    store.send(.key("Enter"))
                    typingFocused = true
                }
            Button {
                store.send(.key("Backspace"))
            } label: {
                Image(systemName: "delete.left")
            }
            .tint(CompanionTheme.ink)
            .accessibilityLabel("Delete")
        }
        .padding(.horizontal, CompanionSpace.s12)
        .padding(.vertical, CompanionSpace.s6)
        .background(CompanionTheme.chromeFill)
    }
}
