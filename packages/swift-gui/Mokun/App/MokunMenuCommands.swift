import AppKit
import SwiftUI

struct MokunMenuCommands: Commands {
    @Bindable var appState: MokunAppState
    @Bindable var apiService: MokunAPIService
    @Bindable var canvasStore: ChatCanvasStore
    let changesReview: ChangesReviewStore
    /// A design page in focus takes the zoom commands and Undo / Redo before the chat text size and the field.
    let designViewers: DesignViewerFocus
    let updates: AppUpdateModel
    @AppStorage(MokunDefaultsKey.bottomTerminalVisible) private var isTerminalVisible = MokunDefaultsKey.Default.bottomTerminalVisible
    @AppStorage(MokunDefaultsKey.designNotesVisible) private var isDesignNotesVisible = MokunDefaultsKey.Default.designNotesVisible
    @AppStorage(MokunDefaultsKey.chatFontSize) private var chatFontSize: Double = MokunDefaultsKey.Default.chatFontSize
    /// Bumped when Settings resets or edits hotkeys so menu shortcuts refresh.
    @AppStorage(MokunDefaultsKey.hotkeyRevision) private var hotkeyRevision: Int = MokunDefaultsKey.Default.hotkeyRevision

    private var hasExportableMessages: Bool {
        apiService.transcriptFacts.hasConversation
    }

    private var isGenerating: Bool {
        apiService.chromeState?.generating == true
    }

    var body: some Commands {
        let _ = hotkeyRevision
        CommandGroup(replacing: .appInfo) {
            Button("About Mokun") {
                MokunAboutPanel.present()
            }
            Button("Check for Updates…") {
                updates.checkForUpdates()
            }
            .disabled(!updates.canCheck)
        }

        CommandGroup(replacing: .appSettings) {
            Button("Settings…") {
                appState.presentSettings()
            }
            .applyHotKey(.settings)
        }

        CommandGroup(replacing: .newItem) {
            Button("New chat") {
                appState.dismissModal()
                NewChatCommand.send()
            }
            .applyHotKey(.newChat)
            .disabled(!apiService.isConnected)

            Button("New incognito chat") {
                appState.dismissModal()
                NotificationCenter.default.post(name: .mokunCreateIncognitoChat, object: nil)
            }
            .applyHotKey(.newIncognitoChat)
            .disabled(!apiService.isConnected || appState.surfaceMode != .chat)

            Button("Open folder…") {
                NotificationCenter.default.post(name: .mokunOpenFolder, object: nil)
            }
            .applyHotKey(.openFolder)
            .disabled(!apiService.isConnected)

            Button("Go to file…") {
                NotificationCenter.default.post(name: .mokunQuickOpen, object: nil)
            }
            .applyHotKey(.quickOpen)
            .disabled(appState.surfaceMode != .code || !apiService.isConnected)

            Divider()

            Button("Export as Markdown…") {
                guard let messages = apiService.currentState?.messages else { return }
                ChatExporter.exportMarkdown(messages: messages, apiService: apiService)
            }
            .disabled(!hasExportableMessages)

            Button("Export as HTML…") {
                guard let messages = apiService.currentState?.messages else { return }
                ChatExporter.exportHTML(messages: messages, apiService: apiService)
            }
            .disabled(!hasExportableMessages)

            Button(String(localized: "Export as JSON…")) {
                guard let messages = apiService.currentState?.messages else { return }
                ChatExporter.exportJSON(messages: messages, apiService: apiService)
            }
            .disabled(!hasExportableMessages)

            Button("Export as PDF…") {
                guard let messages = apiService.currentState?.messages else { return }
                ChatExporter.exportPDF(messages: messages, apiService: apiService)
            }
            .disabled(!hasExportableMessages)
        }

        CommandGroup(replacing: .pasteboard) {
            Button("Cut") {
                NSApp.sendAction(#selector(NSText.cut(_:)), to: nil, from: nil)
            }
            .keyboardShortcut(MokunFixedShortcut.cut.keyboardShortcut)

            Button("Copy") {
                NSApp.sendAction(#selector(NSText.copy(_:)), to: nil, from: nil)
            }
            .keyboardShortcut(MokunFixedShortcut.copy.keyboardShortcut)

            Button("Paste") {
                NSApp.sendAction(#selector(NSText.paste(_:)), to: nil, from: nil)
            }
            .keyboardShortcut(MokunFixedShortcut.paste.keyboardShortcut)

            Divider()

            Button("Select All") {
                NSApp.sendAction(#selector(NSText.selectAll(_:)), to: nil, from: nil)
            }
            .keyboardShortcut(MokunFixedShortcut.selectAll.keyboardShortcut)
        }

        CommandGroup(replacing: .undoRedo) {
            Button("Undo") {
                if designViewers.step(.undo) { return }
                NSApp.sendAction(Selector(("undo:")), to: nil, from: nil)
            }
            .keyboardShortcut(MokunFixedShortcut.undo.keyboardShortcut)

            Button("Redo") {
                if designViewers.step(.redo) { return }
                NSApp.sendAction(Selector(("redo:")), to: nil, from: nil)
            }
            .keyboardShortcut(MokunFixedShortcut.redo.keyboardShortcut)
        }

        CommandGroup(before: .sidebar) {
            Button("Increase text size") {
                if designViewers.zoom(.in) { return }
                chatFontSize = ChatTextSize.larger(than: chatFontSize)
            }
            .applyHotKey(.increaseTextSize)
            .disabled(!ChatTextSize.canGrow(chatFontSize) && !designViewers.offersKeys)

            Button("Decrease text size") {
                if designViewers.zoom(.out) { return }
                chatFontSize = ChatTextSize.smaller(than: chatFontSize)
            }
            .applyHotKey(.decreaseTextSize)
            .disabled(!ChatTextSize.canShrink(chatFontSize) && !designViewers.offersKeys)

            Button("Default text size") {
                if designViewers.zoom(.reset) { return }
                chatFontSize = ChatTextSize.defaultPoints
            }
            .applyHotKey(.resetTextSize)
            .disabled(chatFontSize == ChatTextSize.defaultPoints && !designViewers.offersKeys)

            // Chat text has no fit: this one is the design page's alone, as in the Tauri client.
            Button("Fit") {
                designViewers.zoom(.fit)
            }
            .keyboardShortcut(MokunFixedShortcut.designFit.keyboardShortcut)
            .disabled(!designViewers.offersKeys)

            Button(isDesignNotesVisible ? String(localized: "Hide notes") : String(localized: "Show notes")) {
                isDesignNotesVisible.toggle()
            }
            .disabled(!designViewers.deckNotesOffered)

            Divider()
        }

        CommandGroup(replacing: .sidebar) {
            Button(isTerminalVisible ? "Hide terminal" : "Show terminal") {
                isTerminalVisible.toggle()
            }
            .applyHotKey(.toggleTerminal)

            Button("Toggle changes") {
                changesReview.toggle(in: apiService.displayedSessionId)
            }
            .applyHotKey(.toggleChanges)
            .disabled(appState.surfaceMode != .code || !apiService.isConnected)

            Button("Toggle sidebar") {
                NotificationCenter.default.post(name: .mokunToggleSidebar, object: nil)
            }
            .applyHotKey(.toggleSidebar)

            Button("Toggle inspector") {
                NotificationCenter.default.post(name: .mokunToggleInspector, object: nil)
            }
            .applyHotKey(.toggleInspector)
            .disabled(!appState.surfaceMode.capabilities.showsInspector)

            Button(MokunAction.paneFill.label(isOn: canvasStore.isExpanded(for: apiService.displayedSessionId))) {
                canvasStore.toggleExpanded(sessionId: apiService.displayedSessionId)
            }
            .disabled(!canvasStore.isOpen(for: apiService.displayedSessionId)
                || appState.surfaceMode != .chat
                || appState.presentedModal != nil)

            Button("Close Canvas") {
                canvasStore.close(sessionId: apiService.displayedSessionId)
            }
            .disabled(!canvasStore.isOpen(for: apiService.displayedSessionId))

            Button("Go to chat") {
                appState.dismissModal()
            }
            .applyHotKey(.goToChat)

            // The open ⌘K palette keeps ⌘1-3 for its group jumps: the menu does not claim them then.
            Button("Show Code") {
                NotificationCenter.default.post(name: .mokunSwitchSurface, object: ClientSurface.code)
            }
            .applyHotKey(.showCode)
            .disabled(appState.isSearchPresented)

            Button("Show Chat") {
                NotificationCenter.default.post(name: .mokunSwitchSurface, object: ClientSurface.chat)
            }
            .applyHotKey(.showChat)
            .disabled(appState.isSearchPresented)

            Button("Show Design") {
                NotificationCenter.default.post(name: .mokunSwitchSurface, object: ClientSurface.design)
            }
            .applyHotKey(.showDesign)
            .disabled(appState.isSearchPresented)

            Button("Reveal active file in Explorer") {
                NotificationCenter.default.post(name: .mokunShowExplorer, object: nil)
                NotificationCenter.default.post(name: .mokunRevealActiveEditorFile, object: nil)
            }
            .disabled(appState.surfaceMode != .code)
        }

        CommandMenu("Chat") {
            Button("Search…") {
                NotificationCenter.default.post(name: .mokunSearchEverything, object: GlobalSearchScope.all)
            }
            .applyHotKey(.searchEverything)
            .disabled(!apiService.isConnected)

            Button("Focus composer") {
                NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
            }
            .applyHotKey(.focusComposer)

            Button("Choose a model") {
                appState.dismissModal()
                appState.composerPanels.model += 1
            }
            .applyHotKey(.chooseModel)
            .disabled(!apiService.isConnected)

            Button("Find in thread") {
                appState.dismissModal()
                NotificationCenter.default.post(name: .mokunFindInThread, object: nil)
            }
            .applyHotKey(.findInThread)

            Button("Find in chats or files") {
                NotificationCenter.default.post(name: .mokunSearchEverything, object: GlobalSearchKindFilter.text)
            }
            .applyHotKey(.findInChats)

            Button("Stop generation") {
                NotificationCenter.default.post(name: .mokunStopGeneration, object: nil)
            }
            .applyHotKey(.stopGeneration)
            .disabled(!isGenerating)
        }

        CommandGroup(replacing: .help) {
            Button("Keyboard shortcuts…") {
                appState.presentSettings(.keyboard)
            }

            Button("Show welcome again…") {
                appState.dismissModal()
                appState.isOnboardingPresented = true
            }

            Button("Export Diagnostics…") {
                MokunDiagnosticsExport.export(api: apiService, appState: appState)
            }

            Button("Report a Problem…") {
                MokunDiagnosticsExport.reportProblem()
            }
        }
    }
}

private extension View {
    @ViewBuilder
    func applyHotKey(_ id: MokunHotKeyID) -> some View {
        if let shortcut = MokunHotKeys.keyboardShortcut(for: id) {
            self.keyboardShortcut(shortcut)
        } else {
            self
        }
    }
}

// MARK: - About

enum MokunAboutPanel {
    @MainActor
    static func present() {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "—"
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "—"
        let hash = Bundle.main.object(forInfoDictionaryKey: "MokunBuildHash") as? String

        let alert = NSAlert()
        alert.alertStyle = .informational
        alert.messageText = "Mokun"
        alert.informativeText = """
        Version \(version) (\(build)\(hash.map { ", \($0.prefix(8))" } ?? ""))

        Local AI coding and chat for macOS.
        """
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: String(localized: "Open-source licenses…"))
        if alert.runModal() == .alertSecondButtonReturn {
            OpenSourceLicensesWindow.present()
        }
    }
}
