import XCTest
import MokunGUIKit
@testable import Mokun

@MainActor
final class ChatInputViewModelTests: XCTestCase {
    func testCommandPaletteFiltersAndAcceptsCommand() {
        let viewModel = ChatInputViewModel()
        viewModel.setAvailableComposerCommands(ComposerSlashCommand.forSurface(.code), surfaceMode: .code)

        viewModel.inputText = "/rev"
        viewModel.handleTextChange(viewModel.inputText)

        XCTAssertTrue(viewModel.showCommandPalette)
        XCTAssertEqual(viewModel.commandSuggestions.map(\.id), ["review"])

        viewModel.handleCommandEvent(.tabOrEnter)

        XCTAssertEqual(viewModel.inputText, "/review ")
        XCTAssertFalse(viewModel.showCommandPalette)
        XCTAssertTrue(viewModel.commandSuggestions.isEmpty)
    }

    func testCommandPaletteDismissesAfterCompletedCommand() {
        let viewModel = ChatInputViewModel()
        viewModel.setAvailableComposerCommands(ComposerSlashCommand.forSurface(.code), surfaceMode: .code)

        viewModel.inputText = "/review this file"
        viewModel.handleTextChange(viewModel.inputText)

        XCTAssertFalse(viewModel.showCommandPalette)
        XCTAssertTrue(viewModel.commandSuggestions.isEmpty)
        XCTAssertEqual(viewModel.activeComposerCommand?.id, "review")
    }

    func testChatSurfaceHidesCodeCommandsEvenWhenServerSendsThem() {
        let viewModel = ChatInputViewModel()
        viewModel.setAvailableComposerCommands(ComposerSlashCommand.all, surfaceMode: .chat)

        viewModel.inputText = "/"
        viewModel.handleCommandEvent(.slashTyped)

        XCTAssertTrue(viewModel.showCommandPalette)
        XCTAssertFalse(viewModel.commandSuggestions.contains { $0.category == "Code" })
        XCTAssertTrue(viewModel.commandSuggestions.contains { $0.id == "table" })
        XCTAssertNil(ComposerSlashCommand.leadingCommand(in: "/commit", commands: viewModel.availableComposerCommands))
    }

    func testAutocompleteReplacesHashReferenceWithSelectedPath() {
        let viewModel = ChatInputViewModel()
        viewModel.allWorkspaceFiles = [
            FileSuggestion(id: "src/App.swift", path: "src/App.swift", isDirectory: false),
            FileSuggestion(id: "README.md", path: "README.md", isDirectory: false)
        ]

        viewModel.inputText = "open #"
        viewModel.handleAutocompleteEvent(.hashTyped(cursorUtf16Offset: 6))
        viewModel.inputText = "open #sr"
        viewModel.handleTextChange(viewModel.inputText)

        XCTAssertTrue(viewModel.showAutocomplete)
        XCTAssertEqual(viewModel.autocompleteQuery, "sr")
        XCTAssertEqual(viewModel.autocompleteSuggestions.first?.path, "src/App.swift")

        viewModel.handleAutocompleteEvent(.tabOrEnter)

        XCTAssertEqual(viewModel.inputText, "open #src/App.swift ")
        XCTAssertFalse(viewModel.showAutocomplete)
        XCTAssertNil(viewModel.hashUtf16Offset)
    }

    func testWorkspaceFilesComeOnlyFromSummaryTree() {
        let summary = """
        root: /Users/me/project
        project: demo
        git: main (clean)
        tree:
        README.md
        src/App.swift
        src/App.swift
        """

        XCTAssertEqual(parseWorkspaceFiles(from: summary).map(\.path), ["README.md", "src/App.swift"])
    }

    func testWorkspaceFilesEmptyWithoutTree() {
        XCTAssertTrue(parseWorkspaceFiles(from: "").isEmpty)
        XCTAssertTrue(parseWorkspaceFiles(from: "(loading...)").isEmpty)
        XCTAssertTrue(parseWorkspaceFiles(from: "Project purpose: General chat.\nStorage root: /tmp/chat.").isEmpty)
    }

    func testComposerMcpPinsSurviveFirstSessionIdAssignment() {
        let viewModel = ChatInputViewModel()
        viewModel.chatMcpServers = ["vibedrift", "github"]

        viewModel.adoptComposerMcpPins(from: nil, to: "session-1")

        XCTAssertEqual(viewModel.chatMcpServers, Set(["github", "vibedrift"]))
    }

    func testComposerMcpPinsRestoreWhenSwitchingChats() {
        let viewModel = ChatInputViewModel()
        viewModel.chatMcpServers = ["vibedrift"]
        viewModel.rememberComposerMcpPins(for: "session-a")

        viewModel.adoptComposerMcpPins(from: "session-a", to: "session-b")
        XCTAssertTrue(viewModel.chatMcpServers.isEmpty)

        viewModel.chatMcpServers = ["github"]
        viewModel.adoptComposerMcpPins(from: "session-b", to: "session-a")
        XCTAssertEqual(viewModel.chatMcpServers, Set(["vibedrift"]))
    }

    func testComposerMcpPinsSameSessionIsNoOp() {
        let viewModel = ChatInputViewModel()
        viewModel.chatMcpServers = ["vibedrift"]
        viewModel.adoptComposerMcpPins(from: "session-1", to: "session-1")
        XCTAssertEqual(viewModel.chatMcpServers, Set(["vibedrift"]))
    }

    func testAnOlderComposerRefreshNeverOverwritesANewerOneAndAFailedReadKeepsTheAgents() {
        let viewModel = ChatInputViewModel()
        let stale = viewModel.beginComposerRefresh()
        let fresh = viewModel.beginComposerRefresh()
        viewModel.finishComposerRefresh(fresh, commands: nil, agents: [AgentSummary(name: "morning", title: "Morning")], surfaceMode: .chat)
        viewModel.finishComposerRefresh(stale, commands: nil, agents: [], surfaceMode: .chat)
        XCTAssertEqual(viewModel.mentionableAgents.map(\.id), ["morning"])

        let failed = viewModel.beginComposerRefresh()
        viewModel.finishComposerRefresh(failed, commands: nil, agents: nil, surfaceMode: .chat)
        XCTAssertEqual(viewModel.mentionableAgents.count, 1, "a failed read is not an empty list")
    }

}

@MainActor
final class ChatTextEditorSizingTests: XCTestCase {
    func testResolvedHeightUsesPreferredMinimumForEmptyOrInvalidContent() {
        XCTAssertEqual(AutoSizingScrollView.resolvedHeight(contentHeight: 0), 56)
        XCTAssertEqual(AutoSizingScrollView.resolvedHeight(contentHeight: .nan), 56)
    }

    func testResolvedHeightPreservesContentBetweenMinimumAndMaximum() {
        XCTAssertEqual(AutoSizingScrollView.resolvedHeight(contentHeight: 92), 92)
    }

    func testResolvedHeightCapsLongContentAtMaximum() {
        XCTAssertEqual(AutoSizingScrollView.resolvedHeight(contentHeight: 240), 160)
    }

    func testResolvedHeightKeepsBoundsValidWhenMaximumIsBelowMinimum() {
        XCTAssertEqual(
            AutoSizingScrollView.resolvedHeight(contentHeight: 80, minHeight: 56, maxHeight: 40),
            56
        )
    }

    func testResolvedHeightAllowsUnboundedMaximum() {
        XCTAssertEqual(
            AutoSizingScrollView.resolvedHeight(contentHeight: 92, maxHeight: .infinity),
            92
        )
    }
}

final class ComposerUpdateGateTests: XCTestCase {
    func testFontReappliesOnlyWhenSizeOrFaceChanges() {
        let serif14 = ComposerFont(size: 14, face: .serif)
        XCTAssertFalse(ComposerFontState.needsReapply(applied: serif14, requested: serif14))
        XCTAssertTrue(ComposerFontState.needsReapply(applied: serif14, requested: ComposerFont(size: 15, face: .serif)))
        XCTAssertTrue(ComposerFontState.needsReapply(applied: serif14, requested: ComposerFont(size: 14, face: .sans)))
        XCTAssertTrue(ComposerFontState.needsReapply(applied: nil, requested: serif14))
    }

    func testPlainTypingIsNotAnimated() {
        XCTAssertFalse(ComposerTextChangeMotion.animates(previous: "", text: "", popupOpen: false))
        XCTAssertFalse(ComposerTextChangeMotion.animates(previous: "", text: "hello /world", popupOpen: false))
        XCTAssertFalse(ComposerTextChangeMotion.animates(previous: "", text: "  \nplain", popupOpen: false))
    }

    func testClearingASlashDraftAnimates() {
        XCTAssertTrue(ComposerTextChangeMotion.animates(previous: "/review ", text: "", popupOpen: false))
        XCTAssertFalse(ComposerTextChangeMotion.animates(previous: "plain", text: "", popupOpen: false))
    }

    func testSlashLeadAndOpenPopupAnimate() {
        XCTAssertTrue(ComposerTextChangeMotion.animates(previous: "", text: "/rev", popupOpen: false))
        XCTAssertTrue(ComposerTextChangeMotion.animates(previous: "", text: "  /rev", popupOpen: false))
        XCTAssertTrue(ComposerTextChangeMotion.animates(previous: "", text: "see #fi", popupOpen: true))
    }

}
